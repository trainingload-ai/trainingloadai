import { paceBandLink } from "@/lib/pace-band-link";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { TopographicContourBackdrop } from "@/components/endurance-hub/EnduranceHubPrimitives";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isLocaleAllowedForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  JA_MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_CONFIGS,
  isJaMarathonTargetSlug,
  isMarathonTargetSlug,
  type JaMarathonTargetSlug,
  type MarathonTargetSlug,
} from "@/lib/marathon-target-paces";
import {
  type HalfMarathonCheckpointId,
  type HalfMarathonSplitTagId,
} from "@/lib/half-marathon-target-paces";
import {
  getAllRaceTargetParams,
  getHalfMarathonTargetPageSpec,
  type HalfMarathonTargetClientContent,
  type HalfMarathonTargetPageSpec,
  type HalfMarathonTargetUiCopy,
} from "@/lib/race-target-paces";
import { formatClock } from "@/lib/running-pace";
import { optimizeSeoText } from "@/lib/seo-metadata";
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
import { JaPaceChartHero } from "../../ja-hero";
import {
  HalfMarathonTargetClient,
  JaMarathonTargetClient,
  MarathonTargetClient,
  type JaMarathonRoundingCheck,
  type JaMarathonTargetClientUi,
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

type RelatedLinkItem = {
  href: string;
  label: string;
};

type MarathonTargetCopy = {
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

type JaMarathonTrainingPaceCopy = {
  zone: string;
  pacePerKm: string;
  purpose: string;
};

type JaMarathonTargetCopy = {
  shortLabel: string;
  breadcrumbLabel: string;
  roundingNoteTitle: string;
  roundingNoteBody: string;
  roundingChecks: JaMarathonRoundingCheck[];
  metadata: {
    title: string;
    description: string;
    keywords: string[];
  };
  h1: string;
  subtitle: string;
  benchmarks: TargetBenchmarkCopy[];
  trainingPaces: JaMarathonTrainingPaceCopy[];
  tips: TargetTipCopy[];
  faqs: TargetFaqCopy[];
  siblingLabels: Partial<Record<JaMarathonTargetSlug, string>>;
};

const HALF_CHECKPOINT_IDS: readonly HalfMarathonCheckpointId[] = [
  "5k",
  "10k",
  "15k",
  "20k",
  "finish21k",
];

const HALF_SPLIT_TAG_IDS: readonly HalfMarathonSplitTagId[] = [
  "finish",
  "5k",
  "10k",
  "15k",
  "20k",
  "5mi",
  "10mi",
];

export function generateStaticParams() {
  return getAllRaceTargetParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; distance: string; target: string }>;
}): Promise<Metadata> {
  const { lang, distance, target } = await params;
  const routePath = `/pace-charts/${distance}/${target}`;
  if (!isLocaleAllowedForPath(lang, routePath)) return {};

  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");

  if (lang === "ja" && distance === "marathon" && isJaMarathonTargetSlug(target)) {
    const cfg = JA_MARATHON_TARGET_CONFIGS[target];
    const t = await getTranslations({
      locale: "ja",
      namespace: "marathonTargetPace",
    });
    const targetCopy = t.raw(`targets.${cfg.slug}`) as JaMarathonTargetCopy;
    const pageUrl = absoluteLocalizedUrl(siteUrl, "ja", routePath);
    const ogImageUrl = `${siteUrl}${cfg.ogImage}`;

    return {
      title: targetCopy.metadata.title,
      description: targetCopy.metadata.description,
      keywords: targetCopy.metadata.keywords,
      robots: robotsForPublicPath("ja", routePath),
      alternates: {
        canonical: pageUrl,
        languages: absoluteAlternatesForPath(siteUrl, routePath),
      },
      openGraph: {
        title: targetCopy.metadata.title,
        description: targetCopy.metadata.description,
        type: "website",
        locale: openGraphLocale("ja"),
        url: pageUrl,
        images: [{ url: ogImageUrl }],
      },
      twitter: {
        card: "summary_large_image",
        title: targetCopy.metadata.title,
        description: targetCopy.metadata.description,
        images: [ogImageUrl],
      },
    };
  }

  if (lang !== "en") return {};

  if (distance === "marathon" && isMarathonTargetSlug(target)) {
    const cfg = MARATHON_TARGET_CONFIGS[target];
    const t = await getTranslations({
      locale: "en",
      namespace: "marathonTargetPace",
    });
    const targetCopy = t.raw(`targets.${cfg.slug}`) as MarathonTargetCopy;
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

  if (distance === "half-marathon") {
    const spec = getHalfMarathonTargetPageSpec(target);
    if (!spec) return {};
    const tMeta = await getTranslations({
      locale: "en",
      namespace: `${spec.messageNamespace}.metadata`,
    });
    const pageUrl = `${siteUrl}${spec.routePath}`;
    const ogImageUrl = `${siteUrl}${spec.ogImage}`;
    const keywordsRaw = tMeta.raw("keywords");
    const keywords = Array.isArray(keywordsRaw)
      ? (keywordsRaw as string[])
      : undefined;
    const seo = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: tMeta("title"),
      description: tMeta("description"),
    });
    const ogSeo = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: tMeta("openGraph.title"),
      description: tMeta("openGraph.description"),
    });

    return {
      title: seo.title,
      description: seo.description,
      keywords,
      robots: robotsForPublicPath(lang, spec.routePath),
      alternates: {
        canonical: pageUrl,
        languages: absoluteAlternatesForPath(siteUrl, spec.routePath),
      },
      openGraph: {
        title: ogSeo.title,
        description: ogSeo.description,
        type: "website",
        url: pageUrl,
        images: [{ url: ogImageUrl }],
      },
      twitter: {
        card: "summary_large_image",
        title: ogSeo.title,
        description: ogSeo.description,
        images: [ogImageUrl],
      },
    };
  }

  return {};
}

function buildHalfMarathonClientUiCopy(
  tUi: Awaited<ReturnType<typeof getTranslations>>,
  spec: HalfMarathonTargetPageSpec,
  shortLabel: string,
  bandLabel: string,
): HalfMarathonTargetUiCopy {
  const evenClock = formatClock(spec.targetSeconds);
  const negTotalClock = formatClock(spec.negativeTotalSeconds);
  const negFirstClock = formatClock(spec.negativeFirstSegmentSeconds);
  const negSecondClock = formatClock(spec.negativeSecondSegmentSeconds);
  const bufferClock = formatClock(spec.bufferSeconds);

  const checkpointLabels = Object.fromEntries(
    HALF_CHECKPOINT_IDS.map((id) => [id, tUi(`checkpoints.labels.${id}`)]),
  ) as Record<HalfMarathonCheckpointId, string>;

  const tagLabels = Object.fromEntries(
    HALF_SPLIT_TAG_IDS.map((id) => [id, tUi(`splits.tags.${id}`)]),
  ) as Record<HalfMarathonSplitTagId, string>;

  return {
    summaryAriaLabel: tUi("summary.ariaLabel"),
    avgPacePerMile: tUi("summary.avgPacePerMile"),
    avgPacePerKm: tUi("summary.avgPacePerKm"),
    perMileSuffix: tUi("summary.perMileSuffix"),
    perKmSuffix: tUi("summary.perKmSuffix"),
    speedAndVdotTemplate: String(tUi.raw("summary.speedAndVdot")),
    checkpointsAria: tUi("checkpoints.ariaLabel", { shortLabel }),
    checkpointsCaption: tUi("checkpoints.caption", { shortLabel }),
    colCheckpoint: tUi("checkpoints.colCheckpoint"),
    colEven: tUi("checkpoints.colEven", { time: evenClock }),
    colNegative: tUi("checkpoints.colNegative", { time: negTotalClock }),
    colBuffer: tUi("checkpoints.colBuffer", { time: bufferClock }),
    checkpointLabels,
    splitsSectionTitle: tUi("splits.sectionTitle", { shortLabel }),
    unitLabel: tUi("splits.unitLabel"),
    strategyLabel: tUi("splits.strategyLabel"),
    strategyEvenChip: tUi("splits.strategyEvenChip", { time: evenClock }),
    strategyNegativeChip: tUi("splits.strategyNegativeChip", {
      first: negFirstClock,
      second: negSecondClock,
    }),
    strategyBufferChip: tUi("splits.strategyBufferChip", { time: bufferClock }),
    strategyEvenLabel: tUi("splits.strategyEvenLabel"),
    strategyNegativeLabel: tUi("splits.strategyNegativeLabel", {
      first: negFirstClock,
      second: negSecondClock,
    }),
    strategyBufferLabel: tUi("splits.strategyBufferLabel", {
      time: bufferClock,
    }),
    tableAriaMile: tUi("splits.tableAriaMile", { shortLabel }),
    tableAriaKm: tUi("splits.tableAriaKm", { shortLabel }),
    tableCaptionMile: String(tUi.raw("splits.tableCaptionMile")),
    tableCaptionKm: String(tUi.raw("splits.tableCaptionKm")),
    colMile: tUi("splits.colMile"),
    colKilometer: tUi("splits.colKilometer"),
    colSegmentPace: tUi("splits.colSegmentPace"),
    colSegmentTime: tUi("splits.colSegmentTime"),
    colCumulativeElapsed: tUi("splits.colCumulativeElapsed"),
    colSplitCheckpoint: tUi("splits.colCheckpoint"),
    mileRowTemplate: String(tUi.raw("splits.mileRowLabel")),
    kmRowTemplate: String(tUi.raw("splits.kmRowLabel")),
    finishMileRowLabel: tUi("splits.finishMileRowLabel", {
      distance: spec.finishMilesText,
    }),
    finishKmRowLabel: tUi("splits.finishKmRowLabel", {
      distance: spec.finishKmText,
    }),
    pacePerMileUnit: tUi("splits.pacePerMileUnit"),
    pacePerKmUnit: tUi("splits.pacePerKmUnit"),
    avgPacePerMileTemplate: String(tUi.raw("splits.avgPacePerMile")),
    avgPacePerKmTemplate: String(tUi.raw("splits.avgPacePerKm")),
    unitMiles: tUi("splits.unitMiles"),
    unitKilometers: tUi("splits.unitKilometers"),
    emptyCell: tUi("splits.emptyCell"),
    tagLabels,
    paceBandSectionTitle: tUi("paceBand.sectionTitle", { bandLabel }),
    paceBandLeadTemplate: String(tUi.raw("paceBand.sectionLead")),
    paceBandMetaTemplate: String(tUi.raw("paceBand.metaSummary")),
    downloadPng: tUi("paceBand.downloadPng", { bandLabel }),
    printBand: tUi("paceBand.printBand", { bandLabel }),
    bandTitleTemplate: String(tUi.raw("paceBand.bandTitle")),
    bandCheckpointMile: tUi("paceBand.checkpointMile"),
    bandCheckpointKm: tUi("paceBand.checkpointKm"),
    bandSplit: tUi("paceBand.split"),
    bandElapsed: tUi("paceBand.elapsed"),
    bandFinish: tUi("paceBand.finish"),
    bandCutLine: tUi("paceBand.cutLine"),
    checkpointCardCaption: tUi("paceBand.checkpointCardCaption", {
      shortLabel,
    }),
    pngButton: tUi("paceBand.pngButton"),
  };
}

export default async function RaceTargetPacePage({
  params,
}: {
  params: Promise<{ lang: string; distance: string; target: string }>;
}) {
  const { lang, distance, target } = await params;
  const routePath = `/pace-charts/${distance}/${target}`;
  if (!isLocaleAllowedForPath(lang, routePath)) {
    notFound();
  }

  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");

  if (lang === "ja" && distance === "marathon" && isJaMarathonTargetSlug(target)) {
    const cfg = JA_MARATHON_TARGET_CONFIGS[target];
    const [t, tIntro] = await Promise.all([
      getTranslations({
        locale: "ja",
        namespace: "marathonTargetPace",
      }),
      getTranslations({
        locale: "ja",
        namespace: "toolIntro",
      }),
    ]);
    const targetCopy = t.raw(`targets.${cfg.slug}`) as JaMarathonTargetCopy;
    const clientUi: JaMarathonTargetClientUi = {
      summary: t.raw("ui.summary") as JaMarathonTargetClientUi["summary"],
      rounding: t.raw("ui.rounding") as JaMarathonTargetClientUi["rounding"],
      splits: t.raw("ui.splits") as JaMarathonTargetClientUi["splits"],
      paceBand: t.raw("ui.paceBand") as JaMarathonTargetClientUi["paceBand"],
    };
    const vdotDisplay = `~${cfg.vdotApprox.toFixed(1)}`;
    const pageUrl = absoluteLocalizedUrl(siteUrl, "ja", routePath);
    const parentUrl = absoluteLocalizedUrl(siteUrl, "ja", "/pace-charts/marathon");

    const jsonLd = schemaGraph([
      webPageSchema({
        id: schemaId(pageUrl, "webpage"),
        url: pageUrl,
        name: targetCopy.h1,
        description: targetCopy.metadata.description,
        lang: "ja",
        primaryImageUrl: `${siteUrl}${cfg.ogImage}`,
      }),
      breadcrumbSchema({
        id: schemaId(pageUrl, "breadcrumb"),
        items: [
          { name: t("ui.breadcrumb.home"), item: `${siteUrl}/ja` },
          { name: t("ui.breadcrumb.marathonPaceChart"), item: parentUrl },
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
        mainEntity: normalizeSchemaFaqItems(targetCopy.faqs),
      }),
    ]);

    const relatedLinks: Array<readonly [string, string]> = [
      [
        "/ja/pace-charts/marathon",
        t("ui.relatedSection.links.marathonChart"),
      ],
      ...cfg.siblingSlugs.flatMap(
        (sibSlug): Array<readonly [string, string]> => {
          const label = targetCopy.siblingLabels[sibSlug];
          return label
            ? [[`/ja/pace-charts/marathon/${sibSlug}`, label] as const]
            : [];
        },
      ),
      [
        "/ja/running-pace-calculator",
        t("ui.relatedSection.links.runningPaceCalculator"),
      ],
      [
        "/ja/race-time-predictor",
        t("ui.relatedSection.links.raceTimePredictor"),
      ],
      [
        "/ja/marathon-training-plan",
        t("ui.relatedSection.links.marathonTrainingPlan"),
      ],
      ["/ja/vdot-calculator", t("ui.relatedSection.links.vdotCalculator")],
      [
        `/pace-band-generator?distance=marathon&time=${encodeURIComponent(
          formatClock(cfg.exactSeconds),
        )}&unit=km`,
        t("ui.relatedSection.links.paceBandGenerator"),
      ],
    ];

    return (
      <div className={styles.page}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <JaPaceChartHero
          breadcrumbAriaLabel={t("ui.breadcrumb.ariaLabel")}
          breadcrumbs={[
            { label: t("ui.breadcrumb.home"), href: "/ja" },
            {
              label: t("ui.breadcrumb.marathonPaceChart"),
              href: "/ja/pace-charts/marathon",
            },
            { label: targetCopy.breadcrumbLabel },
          ]}
          title={targetCopy.h1}
          subtitle={targetCopy.subtitle}
          expandLabel={tIntro("expand")}
          collapseLabel={tIntro("collapse")}
        />

        <div className={styles.jaShell}>
          <div className={styles.stack}>
            <JaMarathonTargetClient
              config={cfg}
              targetCopy={{
                shortLabel: targetCopy.shortLabel,
                roundingNoteTitle: targetCopy.roundingNoteTitle,
                roundingNoteBody: targetCopy.roundingNoteBody,
                roundingChecks: targetCopy.roundingChecks,
              }}
              ui={clientUi}
            />

            <section id="readiness" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                {t("ui.readiness.title", { shortLabel: targetCopy.shortLabel })}
              </h2>
              <p className={styles.sectionLead}>
                {t("ui.readiness.leadBeforePredictor", {
                  shortLabel: targetCopy.shortLabel,
                  vdot: vdotDisplay,
                })}
                <Link href="/ja/race-time-predictor">
                  {t("ui.readiness.predictorLinkLabel")}
                </Link>
                {t("ui.readiness.leadBetweenLinks")}
                <Link href="/ja/marathon-training-plan">
                  {t("ui.readiness.planLinkLabel")}
                </Link>
                {t("ui.readiness.leadAfterPlan")}
              </p>

              <div
                className={styles.jaTableWrap}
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
                className={`${styles.jaTableWrap} mt-4`}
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
                      <th scope="col">{t("ui.readiness.colPaceKm")}</th>
                      <th scope="col">
                        {t("ui.readiness.colTrainingPurpose")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {targetCopy.trainingPaces.map((item) => (
                      <tr key={item.zone}>
                        <th scope="row">{item.zone}</th>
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
                  <div key={tip.title} className={styles.jaTipCard}>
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
                          className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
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
                {t("ui.faqSection.title", {
                  shortLabel: targetCopy.shortLabel,
                })}
              </h2>
              <div className={styles.faqTwoCol}>
                {targetCopy.faqs.map((item) => (
                  <ToolFaqItem
                    key={item.question}
                    question={
                      <span className={styles.faqQuestionHeading}>
                        {item.question}
                      </span>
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
                            location: "marathon_target_ja_faq",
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
                      location: "marathon_target_ja_related",
                    }}
                    className={styles.relatedCard}
                  >
                    <span>{label}</span>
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

  if (lang !== "en") {
    notFound();
  }

  if (distance === "marathon" && isMarathonTargetSlug(target)) {
    const cfg = MARATHON_TARGET_CONFIGS[target];
    const t = await getTranslations({
      locale: "en",
      namespace: "marathonTargetPace",
    });
    const targetCopy = t.raw(`targets.${cfg.slug}`) as MarathonTargetCopy;
    const clientUi: MarathonTargetClientUi = {
      summary: t.raw("ui.summary") as MarathonTargetClientUi["summary"],
      splits: t.raw("ui.splits") as MarathonTargetClientUi["splits"],
      paceBand: t.raw("ui.paceBand") as MarathonTargetClientUi["paceBand"],
    };
    const vdotDisplay = `~${cfg.vdotApprox.toFixed(1)}`;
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
        mainEntity: normalizeSchemaFaqItems(targetCopy.faqs),
      }),
    ]);

    const band = paceBandLink(lang);
    const relatedLinks: Array<readonly [string, string]> = [
      ...(band ? ([[band.href, band.label]] as const) : []),
      ["/pace-charts/marathon", t("ui.relatedSection.links.marathonChart")],
      ...(cfg.slug === "3-15"
        ? ([
            [
              "/pace-charts/half-marathon/1-30",
              t("ui.relatedSection.links.halfMarathon130"),
            ],
          ] as const)
        : []),
      ...(cfg.slug === "3-45"
        ? ([
            [
              "/pace-charts/half-marathon/1-45",
              t("ui.relatedSection.links.halfMarathon145"),
            ],
          ] as const)
        : []),
      ...(cfg.slug === "4-00"
        ? ([
            [
              "/pace-charts/half-marathon/2-00",
              t("ui.relatedSection.links.halfMarathon200"),
            ],
          ] as const)
        : []),
      ...cfg.siblingSlugs.flatMap(
        (sibSlug): Array<readonly [string, string]> => {
          const label = targetCopy.siblingLabels[sibSlug];
          return label
            ? [[`/pace-charts/marathon/${sibSlug}`, label] as const]
            : [];
        },
      ),
      ["/vdot-calculator", t("ui.relatedSection.links.vdotCalculator")],
      ["/race-time-predictor", t("ui.relatedSection.links.raceTimePredictor")],
      [
        "/marathon-training-plan",
        t("ui.relatedSection.links.marathonTrainingPlan"),
      ],
      [
        "/running-times/marathon",
        t("ui.relatedSection.links.marathonStandards"),
      ],
      [
        "/running-pace-calculator",
        t("ui.relatedSection.links.runningPaceCalculator"),
      ],
      [
        "/blog/what-to-eat-before-running",
        t("ui.relatedSection.links.preRunFueling"),
      ],
      [
        "/blog/running-electrolytes",
        t("ui.relatedSection.links.runningElectrolytes"),
      ],
    ];

    return (
      <div className={`${styles.page} ${styles.fifteenKPage}`}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <header className={styles.targetHeroHeader}>
          <TopographicContourBackdrop />
          <div className={styles.targetHeroInner}>
            <nav
              aria-label={t("ui.breadcrumb.ariaLabel")}
              className={styles.targetBreadcrumb}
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
            <div className={styles.targetHeroSubtitleWrap}>
              <ToolIntroToggle
                align="center"
                className={styles.targetHeroSubtitle}
              >
                {targetCopy.subtitle}
              </ToolIntroToggle>
            </div>
          </div>
        </header>
        <div className={`${styles.shell} ${styles.targetShell}`}>
          <div className={styles.stack}>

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
                      <th scope="col">
                        {t("ui.readiness.colTrainingPurpose")}
                      </th>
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
                    className="rounded-surface bg-surface p-5"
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
                          className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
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
                {t("ui.faqSection.title", {
                  shortLabel: targetCopy.shortLabel,
                })}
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

  if (distance === "half-marathon") {
    const spec = getHalfMarathonTargetPageSpec(target);
    if (!spec) {
      notFound();
    }

    const [tUi, tMeta, tJsonLd, tPage] = await Promise.all([
      getTranslations({ locale: "en", namespace: "paceChartTargets" }),
      getTranslations({
        locale: "en",
        namespace: `${spec.messageNamespace}.metadata`,
      }),
      getTranslations({
        locale: "en",
        namespace: `${spec.messageNamespace}.jsonLd`,
      }),
      getTranslations({
        locale: "en",
        namespace: `${spec.messageNamespace}.page`,
      }),
    ]);

    const shortLabel = tPage("shortLabel");
    const bandLabel = tPage("bandLabel");
    const title = tPage("title");
    const subtitle = tPage("subtitle");
    const breadcrumbLabel = tPage("breadcrumbLabel");
    const parentBreadcrumbLabel = tPage("parentBreadcrumbLabel");
    const parentPlanLabel = tPage("parentPlanLabel");
    const featureListRaw = tJsonLd.raw("featureList");
    const benchmarksRaw = tPage.raw("benchmarks");
    const trainingPacesRaw = tPage.raw("trainingPaces");
    const tipsRaw = tPage.raw("tips");
    const faqsRaw = tPage.raw("faqs");
    const relatedRaw = tPage.raw("relatedLinks");

    const featureList = Array.isArray(featureListRaw)
      ? (featureListRaw as string[])
      : [];
    const benchmarks = Array.isArray(benchmarksRaw)
      ? (benchmarksRaw as TargetBenchmarkCopy[])
      : [];
    const trainingPaces = Array.isArray(trainingPacesRaw)
      ? (trainingPacesRaw as TargetTrainingPaceCopy[])
      : [];
    const tips = Array.isArray(tipsRaw) ? (tipsRaw as TargetTipCopy[]) : [];
    const faqs = Array.isArray(faqsRaw) ? (faqsRaw as TargetFaqCopy[]) : [];
    const band = paceBandLink(lang);
    const relatedLinks = [
      ...(band ? [{ href: band.href, label: band.label }] : []),
      ...(Array.isArray(relatedRaw) ? (relatedRaw as RelatedLinkItem[]) : []),
    ];

    const clientContent: HalfMarathonTargetClientContent = {
      shortLabel,
      bandLabel,
      milesToggleLabel: tPage("milesToggleLabel"),
      kmToggleLabel: tPage("kmToggleLabel"),
      splitSectionLead: tPage("splitSectionLead"),
      summaryThirdLabel: tPage("summaryThirdLabel"),
      quickChartAlt: tPage("quickChartAlt"),
      roundingNoteTitle: tPage("roundingNoteTitle"),
      roundingNoteBody: tPage("roundingNoteBody"),
    };
    const ui = buildHalfMarathonClientUiCopy(tUi, spec, shortLabel, bandLabel);

    const pageUrl = `${siteUrl}${spec.routePath}`;
    const homeLabel = tUi("breadcrumb.home");
    const paceChartsLabel = tUi("breadcrumb.paceCharts");
    const metadataDescription = tMeta("description");

    const jsonLd = schemaGraph([
      webPageSchema({
        id: schemaId(pageUrl, "webpage"),
        url: pageUrl,
        name: title,
        description: metadataDescription,
        lang,
        primaryImageUrl: `${siteUrl}${spec.quickChartPng}`,
      }),
      breadcrumbSchema({
        id: schemaId(pageUrl, "breadcrumb"),
        items: [
          { name: homeLabel, item: `${siteUrl}/` },
          { name: paceChartsLabel, item: `${siteUrl}/pace-charts` },
          { name: parentBreadcrumbLabel, item: `${siteUrl}${spec.parentPath}` },
          { name: breadcrumbLabel, item: pageUrl },
        ],
      }),
      webApplicationSchema({
        id: schemaId(pageUrl, "calculator"),
        url: pageUrl,
        name: tJsonLd("calculatorName"),
        description: metadataDescription,
        applicationCategory: "SportsApplication",
        featureList,
      }),
      faqPageSchema({
        id: schemaId(pageUrl, "faq"),
        mainEntity: normalizeSchemaFaqItems(faqs),
      }),
    ]);

    return (
      <div className={`${styles.page} ${styles.fifteenKPage}`}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <div className={styles.shell}>
          <div className={styles.stack}>
            <header className={styles.header}>
              <nav
                aria-label={tUi("breadcrumb.ariaLabel")}
                className={styles.breadcrumb}
              >
                <Link href="/">{homeLabel}</Link>
                <span aria-hidden>/</span>
                <Link href="/pace-charts">{paceChartsLabel}</Link>
                <span aria-hidden>/</span>
                <Link href={spec.parentPath}>{parentBreadcrumbLabel}</Link>
                <span aria-hidden>/</span>
                <span>{breadcrumbLabel}</span>
              </nav>
              <h1 className={styles.heroTitle}>{title}</h1>
              <p className={styles.heroSubtitle}>{subtitle}</p>
            </header>

            <HalfMarathonTargetClient
              spec={spec}
              content={clientContent}
              ui={ui}
            />

            <section id="readiness" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                {tUi("readiness.sectionTitle", { shortLabel })}
              </h2>
              <p className={styles.sectionLead}>
                {tUi("readiness.leadBeforeVdot", {
                  shortLabel,
                  vdot: spec.vdotApprox,
                })}{" "}
                <Link href="/vdot-calculator">
                  {tUi("readiness.vdotLinkText")}
                </Link>{" "}
                {tUi("readiness.leadBetweenLinks")}{" "}
                <Link href={spec.parentPlanHref}>{parentPlanLabel}</Link>
                {tUi("readiness.leadAfterPlan")}
              </p>

              <div
                className={styles.tableWrap}
                role="region"
                tabIndex={0}
                aria-label={tUi("readiness.benchmarksAria", { shortLabel })}
              >
                <table className={styles.table}>
                  <caption className="sr-only">
                    {tUi("readiness.benchmarksCaption", { shortLabel })}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{tUi("readiness.colRaceDistance")}</th>
                      <th scope="col">{tUi("readiness.colBenchmarkRange")}</th>
                      <th scope="col">{tUi("readiness.colWhatItSignals")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarks.map((item) => (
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
                aria-label={tUi("readiness.trainingPacesAria", { shortLabel })}
              >
                <table className={styles.table}>
                  <caption className="sr-only">
                    {tUi("readiness.trainingPacesCaption", {
                      vdot: spec.vdotApprox,
                      shortLabel,
                    })}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{tUi("readiness.colTrainingZone")}</th>
                      <th scope="col">{tUi("readiness.colPacePerMile")}</th>
                      <th scope="col">{tUi("readiness.colPacePerKm")}</th>
                      <th scope="col">{tUi("readiness.colTrainingPurpose")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trainingPaces.map((item) => (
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
                {tUi("strategy.sectionTitle", { shortLabel })}
              </h2>
              <div className="grid gap-4 md:grid-cols-3">
                {tips.map((tip) => (
                  <div
                    key={tip.title}
                    className="rounded-surface bg-surface p-5"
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
                          className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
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
                {tUi("faq.sectionTitle", { shortLabel })}
              </h2>
              <div className={styles.faqTwoCol}>
                {faqs.map((item) => (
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
                            location: `${spec.analyticsLocationPrefix}_faq`,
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
                {tUi("related.sectionTitle")}
              </h2>
              <div className={styles.relatedGrid}>
                {relatedLinks.map(({ href, label }) => (
                  <TrackedLink
                    key={href}
                    href={href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href,
                      label,
                      location: `${spec.analyticsLocationPrefix}_related`,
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

  notFound();
}

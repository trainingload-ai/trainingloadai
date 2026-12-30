import { paceBandLink } from "@/lib/pace-band-link";
import Link from "next/link";
import { i18n } from "@/lib/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { optimizeSeoText } from "@/lib/seo-metadata";
import { getLactateCopy } from "@/lib/lactate-curve-copy";
import { JsonLd } from "@/components/JsonLd";
import { ToolCatalogCard, toolToneStyle } from "@/components/ToolCatalogCard";
import { TopographicPageHero } from "@/components/TopographicPageHero";
import {
  ArrowRight,
  Calculator,
  Droplets,
  FileChartColumn,
  FileSpreadsheet,
  Flame,
  FlaskConical,
  GitMerge,
  Map,
  RefreshCw,
  Scale,
  Target,
  Trophy,
  Wind,
  Wrench,
} from "lucide-react";
import {
  ClimbIcon,
  CoachIcon,
  HeartRateIcon,
  HikingIcon,
  LoadIcon,
  PaceIcon,
  PowerIcon,
  RideIcon,
  RowingIcon,
  RunIcon,
  SwimIcon,
  TriathlonIcon,
  WorkoutIcon,
  sportIcons,
} from "@/components/icons/client-icons";
import {
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
  localePrefix,
  withLocalePath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  breadcrumbSchema,
  itemListSchema,
  schemaGraph,
  schemaId,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  endurancePlanHubSlugs,
  normalizeEndurancePlanHub,
  type EndurancePlanHub,
  type EndurancePlanHubCollection,
} from "@/lib/endurance-plan-hubs";

const toolTones = {
  ai: "var(--brand)",
  planned: "var(--chart-planned)",
  running: "var(--chart-fitness)",
  race: "var(--chart-warning)",
  physiology: "var(--chart-actual)",
  power: "var(--warning)",
  load: "var(--chart-fatigue)",
  heart: "var(--chart-danger)",
  swim: "var(--info)",
  files: "var(--muted-foreground)",
  routes: "var(--success)",
} as const;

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
  const t = await getTranslations({
    locale: lang,
    namespace: "tools.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw) ? keywordsRaw : undefined;
  const seo = optimizeSeoText({
    locale: lang,
    context: "product",
    title: t("title"),
    description: t("description"),
  });
  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, "/tools"),
    alternates: {
      canonical: `${siteUrl}${prefix}/tools`,
      languages: absoluteAlternatesForPath(siteUrl, "/tools"),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: `${siteUrl}${prefix}/tools`,
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
    },
  };
}

export default async function ToolsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const lactateCopy = await getLactateCopy(lang);
  const t = await getTranslations({ locale: lang, namespace: "tools.page" });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const tCommon = await getTranslations({
    locale: lang,
    namespace: "commonLinks",
  });
  const tFreeReview = await getTranslations({
    locale: lang,
    namespace: "freeAiWorkoutReview",
  });
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const prefix = localePrefix(lang);
  const pageUrl = `${siteUrl}${prefix}/tools`;
  const ui = t.raw("ui") as Record<string, string>;
  const toolDetails = t.raw("toolDetails") as Record<
    string,
    { bestFor: string; output: string; question: string; docsLabel: string }
  >;
  const tRunningStandards =
    lang === "ja"
      ? await getTranslations({
          locale: "ja",
          namespace: "runningStandards",
        })
      : null;
  const tFitFileViewer = await getTranslations({
    locale: lang,
    namespace: "fitFileViewer",
  });
  const tCombineFitFiles = await getTranslations({
    locale: lang,
    namespace: "combineFitFiles",
  });
  const tCombineGpxFiles =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "combineGpxFiles",
        })
      : null;
  const tFitFileRepair =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "fitFileRepair.hub",
        })
      : null;
  const tAgeGrading =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "ageGradingCalculator.hub",
        })
      : null;
  const tWattsPerKg =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "wattsPerKgCalculator.hub",
        })
      : null;
  const tStationaryBikeCalorie =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "stationaryBikeCalorieCalculator.hub",
        })
      : null;
  const tRowingCalorie =
    lang === "en" && isEnglishOnlyIndexedPath("/rowing-calorie-calculator")
      ? await getTranslations({
          locale: "en",
          namespace: "rowingCalorieCalculator.hub",
        })
      : null;
  const tHikingCalorie =
    lang === "en" && isEnglishOnlyIndexedPath("/hiking-calorie-calculator")
      ? await getTranslations({
          locale: "en",
          namespace: "hikingCalorieCalculator.hub",
        })
      : null;
  const tTrackSplit =
    lang === "en" && isEnglishOnlyIndexedPath("/track-split-calculator")
      ? await getTranslations({
          locale: "en",
          namespace: "trackSplitCalculator.hub",
        })
      : null;
  const tCarbLoading =
    lang === "en" && isEnglishOnlyIndexedPath("/carb-loading-calculator")
      ? await getTranslations({
          locale: "en",
          namespace: "carbLoadingCalculator.catalog",
        })
      : null;
  const tRaceWeight =
    lang === "en" && isEnglishOnlyIndexedPath("/race-weight-calculator")
      ? await getTranslations({
          locale: "en",
          namespace: "raceWeightCalculator.catalog",
        })
      : null;
  const tSweatRate =
    lang === "en" && isEnglishOnlyIndexedPath("/sweat-rate-calculator")
      ? await getTranslations({
          locale: "en",
          namespace: "sweatRateCalculator.catalog",
        })
      : null;
  const tGradePace =
    lang === "en" && isEnglishOnlyIndexedPath("/grade-adjusted-pace-calculator")
      ? await getTranslations({ locale: lang, namespace: "gradeAdjustedPaceCalculator.hub" })
      : null;
  const band = paceBandLink(lang);
  const tSwimmingCalorie =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "swimmingCalorieCalculator.hub",
        })
      : null;
  const tAltitudePace =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "altitudePaceCalculator.hub",
        })
      : null;
  const tCooperTest =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "cooperTestCalculator.hub",
        })
      : null;
  const tHubs = await getTranslations({
    locale: lang,
    namespace: "endurancePlanHubs",
  });
  const hubCollection = tHubs.raw("collection") as EndurancePlanHubCollection;
  const planHubs = endurancePlanHubSlugs.map((slug) => {
    const hub = normalizeEndurancePlanHub(
      tHubs.raw(`pages.${slug}`) as EndurancePlanHub,
      slug,
    );
    const visual = {
      icon: sportIcons[hub.appIntent],
      tone: hub.appIntent === "cycling"
        ? toolTones.power
        : hub.appIntent === "swimming"
          ? toolTones.swim
          : toolTones.physiology,
    };
    return {
      key: slug,
      title: hub.cardTitle,
      description: hub.cardDescription,
      href: withLocalePath(lang, hub.routePath),
      ...visual,
      signal: hub.cardMeta,
      type: hubCollection.toolsGroup,
      bestFor: hubCollection.cardBadge,
      output: hub.weeks,
      question: hub.honestyTitle,
      docsHref: withLocalePath(lang, hub.routePath),
      docsLabel: hubCollection.cardCta,
    };
  });

  const tools = [
    {
      key: "lactateCurveCalculator",
      title: lactateCopy.title,
      description: lactateCopy.description,
      href: withLocalePath(lang, "/lactate-curve-calculator"),
      icon: FlaskConical,
      tone: toolTones.physiology,
      signal: "LT1 / LT2",
      type: ui.training,
      bestFor: lactateCopy.inputTitle,
      output: lactateCopy.report,
      question: lactateCopy.instructionsTitle,
      docsHref: withLocalePath(
        lang,
        "/docs/metrics/physiology/lactate-threshold",
      ),
      docsLabel: lactateCopy.methodsTitle,
      featured: false,
    },
    {
      key: "freeAiWorkoutReview",
      title: tFreeReview("title"),
      description: tFreeReview("metadata.description"),
      href: withLocalePath(lang, "/free-ai-workout-review"),
      icon: CoachIcon,
      tone: toolTones.ai,
      signal: "AI REVIEW",
      type: ui.training,
      bestFor: (tFreeReview.raw("trust") as string[])[0],
      output: tFreeReview("result.title"),
      question: tFreeReview("form.questionPlaceholder"),
      docsHref: withLocalePath(lang, "/training-analysis"),
      docsLabel: tFreeReview("result.cta"),
      featured: true,
    },
    {
      key: "workoutEditor",
      title: t("workoutEditor.title"),
      description: t("workoutEditor.description"),
      href: withLocalePath(lang, "/workout-editor"),
      icon: WorkoutIcon,
      tone: toolTones.planned,
      signal: "WORKOUT",
      type: ui.training,
      bestFor: toolDetails.workoutEditor.bestFor,
      output: toolDetails.workoutEditor.output,
      question: toolDetails.workoutEditor.question,
      docsHref: withLocalePath(lang, "/docs/planning/manual-workout-editor"),
      docsLabel: toolDetails.workoutEditor.docsLabel,
      featured: true,
    },
    {
      key: "vdotCalculator",
      title: t("vdotCalculator.title"),
      description: t("vdotCalculator.description"),
      href: withLocalePath(lang, "/vdot-calculator"),
      icon: Target,
      tone: toolTones.running,
      signal: "VDOT",
      type: ui.training,
      bestFor: toolDetails.vdotCalculator.bestFor,
      output: toolDetails.vdotCalculator.output,
      question: toolDetails.vdotCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/pace/zones"),
      docsLabel: toolDetails.vdotCalculator.docsLabel,
      featured: true,
    },
    {
      key: "runningPaceCalculator",
      title: t("runningPaceCalculator.title"),
      description: t("runningPaceCalculator.description"),
      href: withLocalePath(lang, "/running-pace-calculator"),
      icon: RunIcon,
      tone: toolTones.running,
      signal: "PACE",
      type: ui.training,
      bestFor: toolDetails.runningPaceCalculator.bestFor,
      output: toolDetails.runningPaceCalculator.output,
      question: toolDetails.runningPaceCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/pace/zones"),
      docsLabel: toolDetails.runningPaceCalculator.docsLabel,
      featured: false,
    },
    ...(tRunningStandards
      ? [
          {
            key: "runningTimes5k",
            title: t("runningTimes5k.title"),
            description: t("runningTimes5k.description"),
            href: withLocalePath(lang, "/running-times/5k"),
            icon: RunIcon,
            tone: toolTones.running,
            signal: t("runningTimes5k.signal"),
            type: ui.training,
            bestFor: t("runningTimes5k.bestFor"),
            output: t("runningTimes5k.output"),
            question: tRunningStandards("distances.5k.calculator.heading"),
            docsHref: withLocalePath(lang, "/running-times/5k"),
            docsLabel: ui.openTool,
            featured: false,
          },
          {
            key: "runningTimes10k",
            title: t("runningTimes10k.title"),
            description: t("runningTimes10k.description"),
            href: withLocalePath(lang, "/running-times/10k"),
            icon: RunIcon,
            tone: toolTones.running,
            signal: t("runningTimes10k.signal"),
            type: ui.training,
            bestFor: t("runningTimes10k.bestFor"),
            output: t("runningTimes10k.output"),
            question: tRunningStandards("distances.10k.calculator.heading"),
            docsHref: withLocalePath(lang, "/running-times/10k"),
            docsLabel: ui.openTool,
            featured: false,
          },
          {
            key: "runningTimesHalfMarathon",
            title: t("runningTimesHalfMarathon.title"),
            description: t("runningTimesHalfMarathon.description"),
            href: withLocalePath(lang, "/running-times/half-marathon"),
            icon: Trophy,
            tone: toolTones.running,
            signal: t("runningTimesHalfMarathon.signal"),
            type: ui.training,
            bestFor: t("runningTimesHalfMarathon.bestFor"),
            output: t("runningTimesHalfMarathon.output"),
            question: tRunningStandards(
              "distances.half-marathon.calculator.heading",
            ),
            docsHref: withLocalePath(lang, "/running-times/half-marathon"),
            docsLabel: ui.openTool,
            featured: false,
          },
        ]
      : []),
    ...(band
      ? [
          {
            key: "paceBandGenerator",
            title: band.title,
            description: band.description,
            href: band.href,
            icon: Target,
            tone: toolTones.running,
            signal: band.signal,
            type: ui.training,
            bestFor: band.bestFor,
            output: band.output,
            question: band.question,
            docsHref: "/pace-charts",
            docsLabel: band.docsLabel,
            featured: false,
          },
        ]
      : []),
    ...(tAltitudePace
      ? [
          {
            key: "altitudePaceCalculator",
            title: tAltitudePace("title"),
            description: tAltitudePace("description"),
            href: "/altitude-pace-calculator",
            icon: ClimbIcon,
            tone: toolTones.running,
            signal: tAltitudePace("signal"),
            type: ui.training,
            bestFor: tAltitudePace("bestFor"),
            output: tAltitudePace("output"),
            question: tAltitudePace("question"),
            docsHref: "/docs/metrics/pace/grade-adjusted-pace",
            docsLabel: tAltitudePace("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tGradePace
      ? [
          {
            key: "gradeAdjustedPaceCalculator",
            title: tGradePace("title"),
            description: tGradePace("description"),
            href: "/grade-adjusted-pace-calculator",
            icon: ClimbIcon,
            tone: toolTones.running,
            signal: tGradePace("signal"),
            type: ui.training,
            bestFor: tGradePace("bestFor"),
            output: tGradePace("output"),
            question: tGradePace("question"),
            docsHref: "/docs/metrics/pace/grade-adjusted-pace",
            docsLabel: tGradePace("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tAgeGrading
      ? [
          {
            key: "ageGradingCalculator",
            title: tAgeGrading("title"),
            description: tAgeGrading("description"),
            href: "/age-grading-calculator",
            icon: Trophy,
            tone: toolTones.running,
            signal: tAgeGrading("signal"),
            type: ui.training,
            bestFor: tAgeGrading("bestFor"),
            output: tAgeGrading("output"),
            question: tAgeGrading("question"),
            docsHref: "/running-times/5k",
            docsLabel: tAgeGrading("docsLabel"),
            featured: false,
          },
        ]
      : []),
    {
      key: "raceTimePredictor",
      title: t("raceTimePredictor.title"),
      description: t("raceTimePredictor.description"),
      href: withLocalePath(lang, "/race-time-predictor"),
      icon: Trophy,
      tone: toolTones.race,
      signal: "RACE",
      type: ui.training,
      bestFor: toolDetails.raceTimePredictor.bestFor,
      output: toolDetails.raceTimePredictor.output,
      question: toolDetails.raceTimePredictor.question,
      docsHref: withLocalePath(lang, "/vdot-calculator"),
      docsLabel: toolDetails.raceTimePredictor.docsLabel,
      featured: true,
    },
    {
      key: "vo2MaxCalculator",
      title: t("vo2MaxCalculator.title"),
      description: t("vo2MaxCalculator.description"),
      href: withLocalePath(lang, "/vo2-max-calculator"),
      icon: Wind,
      tone: toolTones.physiology,
      signal: "VO2 Max",
      type: ui.training,
      bestFor: toolDetails.vo2MaxCalculator.bestFor,
      output: toolDetails.vo2MaxCalculator.output,
      question: toolDetails.vo2MaxCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/maximal-oxygen-uptake"),
      docsLabel: toolDetails.vo2MaxCalculator.docsLabel,
      featured: true,
    },
    ...(tCooperTest
      ? [
          {
            key: "cooperTestCalculator",
            title: tCooperTest("title"),
            description: tCooperTest("description"),
            href: "/cooper-test-calculator",
            icon: Wind,
            tone: toolTones.physiology,
            signal: tCooperTest("signal"),
            type: ui.training,
            bestFor: tCooperTest("bestFor"),
            output: tCooperTest("output"),
            question: tCooperTest("question"),
            docsHref: "/docs/metrics/maximal-oxygen-uptake",
            docsLabel: tCooperTest("docsLabel"),
            featured: false,
          },
        ]
      : []),
    {
      key: "estimateCp",
      title: t("estimateCp.title"),
      description: t("estimateCp.description"),
      href: withLocalePath(lang, "/ftp-calculator"),
      icon: RideIcon,
      tone: toolTones.power,
      signal: "FTP",
      type: ui.training,
      bestFor: toolDetails.estimateCp.bestFor,
      output: toolDetails.estimateCp.output,
      question: toolDetails.estimateCp.question,
      docsHref: withLocalePath(lang, "/docs/metrics/power/critical-power"),
      docsLabel: toolDetails.criticalPowerCalculator.docsLabel,
      featured: true,
    },
    ...(tWattsPerKg
      ? [
          {
            key: "wattsPerKgCalculator",
            title: tWattsPerKg("title"),
            description: tWattsPerKg("description"),
            href: "/watts-per-kg-calculator",
            icon: RideIcon,
            tone: toolTones.power,
            signal: tWattsPerKg("signal"),
            type: ui.training,
            bestFor: tWattsPerKg("bestFor"),
            output: tWattsPerKg("output"),
            question: tWattsPerKg("question"),
            docsHref: "/ftp-calculator",
            docsLabel: tWattsPerKg("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tStationaryBikeCalorie
      ? [
          {
            key: "stationaryBikeCalorieCalculator",
            title: tStationaryBikeCalorie("title"),
            description: tStationaryBikeCalorie("description"),
            href: "/stationary-bike-calorie-calculator",
            icon: RideIcon,
            tone: toolTones.power,
            signal: tStationaryBikeCalorie("signal"),
            type: ui.training,
            bestFor: tStationaryBikeCalorie("bestFor"),
            output: tStationaryBikeCalorie("output"),
            question: tStationaryBikeCalorie("question"),
            docsHref: "/cycling-calorie-calculator",
            docsLabel: tStationaryBikeCalorie("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tRowingCalorie
      ? [
          {
            key: "rowingCalorieCalculator",
            title: tRowingCalorie("title"),
            description: tRowingCalorie("description"),
            href: "/rowing-calorie-calculator",
            icon: RowingIcon,
            tone: toolTones.load,
            signal: tRowingCalorie("signal"),
            type: ui.training,
            bestFor: tRowingCalorie("bestFor"),
            output: tRowingCalorie("output"),
            question: tRowingCalorie("question"),
            docsHref: "/training-load-calculator",
            docsLabel: tRowingCalorie("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tHikingCalorie
      ? [
          {
            key: "hikingCalorieCalculator",
            title: tHikingCalorie("title"),
            description: tHikingCalorie("description"),
            href: "/hiking-calorie-calculator",
            icon: HikingIcon,
            tone: toolTones.running,
            signal: tHikingCalorie("signal"),
            type: ui.training,
            bestFor: tHikingCalorie("bestFor"),
            output: tHikingCalorie("output"),
            question: tHikingCalorie("question"),
            docsHref: "/grade-adjusted-pace-calculator",
            docsLabel: tHikingCalorie("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tTrackSplit
      ? [
          {
            key: "trackSplitCalculator",
            title: tTrackSplit("title"),
            description: tTrackSplit("description"),
            href: "/track-split-calculator",
            icon: PaceIcon,
            tone: toolTones.running,
            signal: tTrackSplit("signal"),
            type: ui.training,
            bestFor: tTrackSplit("bestFor"),
            output: tTrackSplit("output"),
            question: tTrackSplit("question"),
            docsHref: "/vdot-calculator",
            docsLabel: tTrackSplit("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tCarbLoading
      ? [
          {
            key: "carbLoadingCalculator",
            title: tCarbLoading("title"),
            description: tCarbLoading("description"),
            href: "/carb-loading-calculator",
            icon: Flame,
            tone: toolTones.race,
            signal: tCarbLoading("signal"),
            type: ui.training,
            bestFor: tCarbLoading("bestFor"),
            output: tCarbLoading("output"),
            question: tCarbLoading("question"),
            docsHref: "/blog/what-to-eat-before-running",
            docsLabel: tCarbLoading("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tRaceWeight
      ? [
          {
            key: "raceWeightCalculator",
            title: tRaceWeight("title"),
            description: tRaceWeight("description"),
            href: "/race-weight-calculator",
            icon: Scale,
            tone: toolTones.physiology,
            signal: tRaceWeight("signal"),
            type: ui.training,
            bestFor: tRaceWeight("bestFor"),
            output: tRaceWeight("output"),
            question: tRaceWeight("question"),
            docsHref: "/vdot-calculator",
            docsLabel: tRaceWeight("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tSweatRate
      ? [
          {
            key: "sweatRateCalculator",
            title: tSweatRate("title"),
            description: tSweatRate("description"),
            href: "/sweat-rate-calculator",
            icon: Droplets,
            tone: toolTones.swim,
            signal: tSweatRate("signal"),
            type: ui.training,
            bestFor: tSweatRate("bestFor"),
            output: tSweatRate("output"),
            question: tSweatRate("question"),
            docsHref: "/blog/running-electrolytes",
            docsLabel: tSweatRate("docsLabel"),
            featured: false,
          },
        ]
      : []),
    ...(tSwimmingCalorie
      ? [
          {
            key: "swimmingCalorieCalculator",
            title: tSwimmingCalorie("title"),
            description: tSwimmingCalorie("description"),
            href: "/swimming-calorie-calculator",
            icon: SwimIcon,
            tone: toolTones.swim,
            signal: tSwimmingCalorie("signal"),
            type: ui.training,
            bestFor: tSwimmingCalorie("bestFor"),
            output: tSwimmingCalorie("output"),
            question: tSwimmingCalorie("question"),
            docsHref: "/css-calculator",
            docsLabel: tSwimmingCalorie("docsLabel"),
            featured: false,
          },
        ]
      : []),
    {
      key: "tssCalculator",
      title: t("tssCalculator.title"),
      description: t("tssCalculator.description"),
      href: withLocalePath(lang, "/tss-calculator"),
      icon: Calculator,
      tone: toolTones.load,
      signal: "TSS",
      type: ui.training,
      bestFor: toolDetails.tssCalculator.bestFor,
      output: toolDetails.tssCalculator.output,
      question: toolDetails.tssCalculator.question,
      docsHref: withLocalePath(
        lang,
        "/docs/metrics/training-load/training-stress-score",
      ),
      docsLabel: toolDetails.tssCalculator.docsLabel,
      featured: true,
    },
    {
      key: "trainingLoadCalculator",
      title: t("trainingLoadCalculator.title"),
      description: t("trainingLoadCalculator.description"),
      href: withLocalePath(lang, "/training-load-calculator"),
      icon: LoadIcon,
      tone: toolTones.load,
      signal: "PMC",
      type: ui.training,
      bestFor: toolDetails.trainingLoadCalculator.bestFor,
      output: toolDetails.trainingLoadCalculator.output,
      question: toolDetails.trainingLoadCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/pmc/chronic-training-load"),
      docsLabel: toolDetails.trainingLoadCalculator.docsLabel,
      featured: true,
    },
    {
      key: "criticalPowerCalculator",
      title: t("criticalPowerCalculator.title"),
      description: t("criticalPowerCalculator.description"),
      href: withLocalePath(lang, "/critical-power-calculator"),
      icon: PowerIcon,
      tone: toolTones.power,
      signal: "CP",
      type: ui.training,
      bestFor: toolDetails.criticalPowerCalculator.bestFor,
      output: toolDetails.criticalPowerCalculator.output,
      question: toolDetails.criticalPowerCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/power/critical-power"),
      docsLabel: toolDetails.estimateCp.docsLabel,
      featured: false,
    },
    {
      key: "cssCalculator",
      title: t("cssCalculator.title"),
      description: t("cssCalculator.description"),
      href: withLocalePath(lang, "/css-calculator"),
      icon: SwimIcon,
      tone: toolTones.swim,
      signal: "CSS",
      type: ui.training,
      bestFor: toolDetails.cssCalculator.bestFor,
      output: toolDetails.cssCalculator.output,
      question: toolDetails.cssCalculator.question,
      docsHref: withLocalePath(
        lang,
        "/docs/metrics/training-load/training-stress-score",
      ),
      docsLabel: toolDetails.cssCalculator.docsLabel,
      featured: true,
    },
    {
      key: "lactateThresholdCalculator",
      title: t("lactateThresholdCalculator.title"),
      description: t("lactateThresholdCalculator.description"),
      href: withLocalePath(lang, "/lactate-threshold-calculator"),
      icon: FlaskConical,
      tone: toolTones.physiology,
      signal: "THR",
      type: ui.training,
      bestFor: toolDetails.lactateThresholdCalculator.bestFor,
      output: toolDetails.lactateThresholdCalculator.output,
      question: toolDetails.lactateThresholdCalculator.question,
      docsHref: withLocalePath(
        lang,
        "/docs/metrics/physiology/lactate-threshold",
      ),
      docsLabel: toolDetails.lactateThresholdCalculator.docsLabel,
      featured: false,
    },
    {
      key: "maxHeartRateCalculator",
      title: t("maxHeartRateCalculator.title"),
      description: t("maxHeartRateCalculator.description"),
      href: withLocalePath(lang, "/max-heart-rate-calculator"),
      icon: HeartRateIcon,
      tone: toolTones.heart,
      signal: "HRmax",
      type: ui.training,
      bestFor: toolDetails.maxHeartRateCalculator.bestFor,
      output: toolDetails.maxHeartRateCalculator.output,
      question: toolDetails.maxHeartRateCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/heart-rate/zones"),
      docsLabel: toolDetails.heartRateZonesCalculator.docsLabel,
      featured: false,
    },
    {
      key: "heartRateZonesCalculator",
      title: t("heartRateZonesCalculator.title"),
      description: t("heartRateZonesCalculator.description"),
      href: withLocalePath(lang, "/heart-rate-zones-calculator"),
      icon: HeartRateIcon,
      tone: toolTones.heart,
      signal: "HR ZONES",
      type: ui.training,
      bestFor: toolDetails.heartRateZonesCalculator.bestFor,
      output: toolDetails.heartRateZonesCalculator.output,
      question: toolDetails.heartRateZonesCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/heart-rate/zones"),
      docsLabel: toolDetails.maxHeartRateCalculator.docsLabel,
      featured: false,
    },
    {
      key: "zone2HeartRateCalculator",
      title: t("zone2HeartRateCalculator.title"),
      description: t("zone2HeartRateCalculator.description"),
      href: withLocalePath(lang, "/zone-2-heart-rate-calculator"),
      icon: HeartRateIcon,
      tone: toolTones.heart,
      signal: "ZONE 2",
      type: ui.training,
      bestFor: toolDetails.zone2HeartRateCalculator.bestFor,
      output: toolDetails.zone2HeartRateCalculator.output,
      question: toolDetails.zone2HeartRateCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/heart-rate/zones"),
      docsLabel: toolDetails.zone2HeartRateCalculator.docsLabel,
      featured: true,
    },
    {
      key: "brickWorkout",
      title: t("brickWorkout.title"),
      description: t("brickWorkout.description"),
      href: withLocalePath(lang, "/brick-workout"),
      icon: TriathlonIcon,
      tone: toolTones.planned,
      signal: "BRICK",
      type: ui.training,
      bestFor: toolDetails.brickWorkout.bestFor,
      output: toolDetails.brickWorkout.output,
      question: toolDetails.brickWorkout.question,
      docsHref: withLocalePath(lang, "/olympic-triathlon-training-plan"),
      docsLabel: toolDetails.brickWorkout.docsLabel,
      featured: false,
    },
    {
      key: "powerZonesCalculator",
      title: t("powerZonesCalculator.title"),
      description: t("powerZonesCalculator.description"),
      href: withLocalePath(lang, "/power-zones-calculator"),
      icon: PaceIcon,
      tone: toolTones.power,
      signal: "POWER",
      type: ui.training,
      bestFor: toolDetails.powerZonesCalculator.bestFor,
      output: toolDetails.powerZonesCalculator.output,
      question: toolDetails.powerZonesCalculator.question,
      docsHref: withLocalePath(lang, "/docs/metrics/power/zones"),
      docsLabel: toolDetails.powerZonesCalculator.docsLabel,
      featured: false,
    },
    {
      key: "fitFileViewer",
      title: tFitFileViewer("page.title"),
      description: tFitFileViewer("hub.description"),
      href: withLocalePath(lang, "/fit-file-viewer"),
      icon: FileChartColumn,
      tone: toolTones.files,
      signal: "FIT VIEW",
      type: ui.utility,
      bestFor: tFitFileViewer("hub.bestFor"),
      output: tFitFileViewer("hub.output"),
      question: tFitFileViewer("hub.question"),
      docsHref: "https://developer.garmin.com/fit/",
      docsLabel: tFitFileViewer("hub.docsLabel"),
      featured: false,
    },
    ...(lang === "ja"
      ? [
          {
            key: "fitToCsv",
            title: t("fitToCsv.title"),
            description: t("fitToCsv.description"),
            href: withLocalePath(lang, "/fit-to-csv"),
            icon: FileSpreadsheet,
            tone: toolTones.files,
            signal: t("fitToCsv.signal"),
            type: ui.utility,
            bestFor: t("fitToCsv.title"),
            output: t("fitToCsv.output"),
            question: t("fitToCsv.description"),
            docsHref: withLocalePath(lang, "/fit-to-csv"),
            docsLabel: ui.openTool,
            featured: false,
          },
        ]
      : []),
    ...(lang === "en"
      ? [
          {
            key: "combineFitFiles",
            title: tCombineFitFiles("hub.title"),
            description: tCombineFitFiles("hub.description"),
            href: "/combine-fit-files",
            icon: GitMerge,
            tone: toolTones.files,
            signal: tCombineFitFiles("hub.signal"),
            type: ui.utility,
            bestFor: tCombineFitFiles("hub.bestFor"),
            output: tCombineFitFiles("hub.output"),
            question: tCombineFitFiles("hub.question"),
            docsHref: "https://developer.garmin.com/fit/",
            docsLabel: tCombineFitFiles("hub.docsLabel"),
            featured: false,
          },
          ...(tCombineGpxFiles
            ? [
                {
                  key: "combineGpxFiles",
                  title: tCombineGpxFiles("hub.title"),
                  description: tCombineGpxFiles("hub.description"),
                  href: "/combine-gpx-files",
                  icon: GitMerge,
                  tone: toolTones.routes,
                  signal: tCombineGpxFiles("hub.signal"),
                  type: ui.utility,
                  bestFor: tCombineGpxFiles("hub.bestFor"),
                  output: tCombineGpxFiles("hub.output"),
                  question: tCombineGpxFiles("hub.question"),
                  docsHref: "https://www.topografix.com/gpx/1/1/",
                  docsLabel: tCombineGpxFiles("hub.docsLabel"),
                  featured: false,
                },
              ]
            : []),
          ...(tFitFileRepair
            ? [
                {
                  key: "fitFileRepair",
                  title: tFitFileRepair("title"),
                  description: tFitFileRepair("description"),
                  href: "/fit-file-repair",
                  icon: Wrench,
                  tone: toolTones.files,
                  signal: tFitFileRepair("signal"),
                  type: ui.utility,
                  bestFor: tFitFileRepair("bestFor"),
                  output: tFitFileRepair("output"),
                  question: tFitFileRepair("question"),
                  docsHref: "https://developer.garmin.com/fit/",
                  docsLabel: tFitFileRepair("docsLabel"),
                  featured: false,
                },
              ]
            : []),
        ]
      : []),
    {
      key: "converter",
      title: t("converter.title"),
      description: t("converter.description"),
      href: withLocalePath(lang, "/converter"),
      icon: RefreshCw,
      tone: toolTones.files,
      signal: "GPX / FIT / TCX",
      type: ui.utility,
      bestFor: toolDetails.converter.bestFor,
      output: toolDetails.converter.output,
      question: toolDetails.converter.question,
      docsHref: withLocalePath(lang, "/docs"),
      docsLabel: toolDetails.converter.docsLabel,
      featured: false,
    },
    {
      key: "fitCourseConverter",
      title: t("fitCourseConverter.title"),
      description: t("fitCourseConverter.description"),
      href: withLocalePath(lang, "/fit-course-converter"),
      icon: Map,
      tone: toolTones.routes,
      signal: "FIT Course",
      type: ui.route,
      bestFor: toolDetails.fitCourseConverter.bestFor,
      output: toolDetails.fitCourseConverter.output,
      question: toolDetails.fitCourseConverter.question,
      docsHref: withLocalePath(lang, "/docs"),
      docsLabel: toolDetails.converter.docsLabel,
      featured: false,
    },
  ];

  const toolGroups = [
    {
      key: "plans",
      label: hubCollection.toolsGroup,
      tools: planHubs,
    },
    {
      key: "training",
      label: ui.training,
      tools: tools.filter((tool) => tool.type === ui.training),
    },
    {
      key: "files",
      label: `${ui.utility} / ${ui.route}`,
      tools: tools.filter((tool) => tool.type !== ui.training),
    },
  ].filter((group) => group.tools.length > 0);
  const featuredTools = tools.filter((tool) => tool.featured).slice(0, 4);
  const toolCount = planHubs.length + tools.length;

  const itemListId = schemaId(pageUrl, "tools");
  const structuredData = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("title"),
      description: t("subtitle"),
      lang,
      type: "CollectionPage",
      mainEntityId: itemListId,
    }),
    itemListSchema({
      id: itemListId,
      items: [
        ...planHubs.map((hub) => ({
          name: hub.title,
          description: hub.description,
          url: `${siteUrl}${hub.href}`,
        })),
        ...tools.map((tool) => ({
          name: tool.title,
          description: tool.description,
          url: `${siteUrl}${tool.href}`,
        })),
      ],
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: tCommon("home"),
          item: `${siteUrl}${prefix}/`,
        },
        {
          name: tCommon("tools"),
          item: pageUrl,
        },
      ],
    }),
  ]);

  return (
    <div className="client-demo-radius overflow-x-clip bg-background text-foreground">
      <JsonLd id="tools-structured-data" data={structuredData} />

      <TopographicPageHero
        badge={ui.badge}
        title={ui.headline}
        subtitle={ui.subtitle}
        expandLabel={tIntro("expand")}
        collapseLabel={tIntro("collapse")}
      >
        <div className="mt-6 flex flex-col items-stretch justify-center gap-2 sm:mt-7 sm:flex-row sm:items-center">
          <Link
            href={withLocalePath(lang, "/running-pace-calculator")}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:translate-y-px"
          >
            {ui.primary}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <Link
            href={withLocalePath(lang, "/docs/metrics/pace/zones")}
            className="inline-flex min-h-11 items-center justify-center rounded-control bg-secondary px-5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:translate-y-px"
          >
            {ui.secondary}
          </Link>
        </div>
      </TopographicPageHero>

      <section className="relative z-10 px-4 pb-12 pt-4 md:px-6 md:pb-16 md:pt-6">
        <div className="mx-auto max-w-7xl">
          <section aria-labelledby="featured-tools-title">
            <div className="mb-4 flex items-end justify-between gap-4 px-1 sm:mb-5">
              <div>
                <h2
                  id="featured-tools-title"
                  className="font-display text-2xl font-bold tracking-tight"
                >
                  {ui.featured}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {ui.compactIntro}
                </p>
              </div>
              <a
                href="#all-tools"
                className="hidden items-center gap-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
              >
                {ui.allTools}
                <ArrowRight aria-hidden="true" className="size-4" />
              </a>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {featuredTools.map((tool, index) => {
                const Icon = tool.icon;
                return (
                  <Link
                    key={tool.href}
                    href={tool.href}
                    data-tool-key={tool.key}
                    style={toolToneStyle(tool.tone)}
                    className={[
                      "group relative flex min-h-[12.5rem] flex-col gap-4 overflow-hidden rounded-feature p-5 transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                      index === 0
                        ? "bg-brand-soft"
                        : "bg-secondary/70 hover:bg-secondary",
                    ].join(" ")}
                  >
                    <div className="flex items-start gap-3">
                      <span className="grid size-12 shrink-0 place-items-center rounded-surface bg-[var(--tool-tone-soft)] text-[var(--tool-tone-strong)]">
                        <Icon aria-hidden="true" className="size-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-2 text-[15px] font-semibold leading-5">
                            {tool.title}
                          </h3>
                          <ArrowRight
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                          />
                        </div>
                        <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--tool-tone-strong)]">
                          {tool.signal}
                        </p>
                      </div>
                    </div>
                    <p className="line-clamp-3 text-[13px] leading-5 text-muted-foreground">
                      {tool.description}
                    </p>
                    <div className="mt-auto flex items-center gap-2 text-xs font-semibold text-foreground/75">
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full bg-[var(--tool-tone)]"
                      />
                      <span className="line-clamp-2">{tool.output}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      </section>

      <section
        id="all-tools"
        className="scroll-mt-20 bg-secondary/55 px-4 py-12 dark:bg-background md:px-6 md:py-16"
      >
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-6 pb-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <div className="max-w-2xl">
              <div className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                {toolCount} · {ui.allTools}
              </div>
              <h2 className="font-display mt-2 text-3xl font-bold tracking-[-0.025em] md:text-4xl">
                {ui.choose}
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground md:text-base md:leading-7">
                {ui.chooseIntro}
              </p>
            </div>
            <nav
              aria-label={ui.allTools}
              className="flex flex-wrap gap-2 md:justify-end"
            >
              {toolGroups.map((group) => (
                <a
                  key={group.key}
                  href={`#${group.key}-tools`}
                  className="inline-flex h-9 items-center gap-2 rounded-control bg-card px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {group.label}
                  <span className="tabular-nums text-xs text-muted-foreground">
                    {group.tools.length}
                  </span>
                </a>
              ))}
            </nav>
          </div>

          <div>
            {toolGroups.map((group) => (
              <section
                key={group.key}
                id={`${group.key}-tools`}
                aria-labelledby={`${group.key}-tools-title`}
                className="scroll-mt-20 py-10 first:pt-8 md:py-12"
              >
                <div className="mb-5 flex items-end justify-between gap-4 px-1">
                  <h3
                    id={`${group.key}-tools-title`}
                    className="font-display text-2xl font-bold tracking-tight"
                  >
                    {group.label}
                  </h3>
                  <span className="text-sm font-medium tabular-nums text-muted-foreground">
                    {group.tools.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {group.tools.map((tool) => (
                    <ToolCatalogCard
                      key={tool.href}
                      href={tool.href}
                      toolKey={tool.key}
                      headingLevel="h4"
                      title={tool.title}
                      description={tool.description}
                      icon={tool.icon}
                      tone={tool.tone}
                      signal={tool.signal}
                      output={{ label: ui.output, value: tool.output }}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ArrowRight,
  Bike,
  BookOpenCheck,
  CalendarDays,
  ChevronDown,
  Clock3,
  Plus,
  Table2,
  Waves,
  Workflow,
} from "lucide-react";
import { i18n } from "@/lib/i18n";
import { optimizeSeoText } from "@/lib/seo-metadata";
import { JsonLd } from "@/components/JsonLd";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  localePrefix,
  withLocalePath,
} from "@/lib/locale-url";
import { type PlanCollectionCopy } from "@/lib/running-plan-pages";
import {
  endurancePlanHubSlugs,
  normalizeEndurancePlanHub,
  type EndurancePlanHub,
  type EndurancePlanHubCollection,
  type EndurancePlanHubSlug,
} from "@/lib/endurance-plan-hubs";
import {
  breadcrumbSchema,
  itemListSchema,
  schemaGraph,
  schemaId,
  schemaLanguage,
} from "@/lib/seo-schema";
import { getRpeScaleContent } from "@/lib/rpe-scale-content";
import {
  RUN_PLAN_TEMPLATES,
  getPlanTemplateVariant,
  normalizePlanTemplateLocale,
  type PlanTemplateDefinition,
} from "@shared/plan-templates";
import { PlanWorkflowStage } from "./PlanWorkflowStage";
import styles from "./plan-landing.module.css";

const PUBLIC_PLAN_ROUTES: Record<PlanTemplateDefinition["key"], string> = {
  RUN_5K_FIRST: "/couch-to-5k-training-plan",
  RUN_5K_FINISH: "/5k-training-plan",
  RUN_5K_IMPROVE: "/5k-training-plan/intermediate",
  RUN_10K_FINISH: "/10k-training-plan",
  RUN_10K_IMPROVE: "/10k-training-plan/improve",
  RUN_10K_TARGET: "/10k-training-plan/target",
  RUN_HALF_FINISH: "/half-marathon-training-plan",
  RUN_HALF_IMPROVE: "/half-marathon-training-plan/improve",
  RUN_HALF_TARGET: "/half-marathon-training-plan/target",
  RUN_MARATHON_FINISH: "/marathon-training-plan",
  RUN_MARATHON_IMPROVE: "/marathon-training-plan/improve",
  RUN_MARATHON_TARGET: "/marathon-training-plan/target",
};

const HUB_WATERMARK: Record<EndurancePlanHubSlug, string> = {
  "cycling-training-plan": "FTP",
  "ironman-70-3-training-plan": "70.3",
  "olympic-triathlon-training-plan": "51.5",
  "swim-training-plan": "CSS",
};

type ExtendedPlanCollectionCopy = PlanCollectionCopy & {
  compareTableToggle?: string;
  otherSportsJump?: string;
};

function HeroContourBackdrop() {
  return (
    <div aria-hidden="true" className={styles.atmosphere}>
      <div className={styles.atmosphereGlow} />
      <svg
        viewBox="0 0 1440 420"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full text-foreground/[0.045]"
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
  );
}

function catalogLabels(lang: string) {
  const normalized = lang.toLowerCase();
  if (normalized.startsWith("zh-hant")) {
    return {
      distances: {
        "5K": "5 公里",
        "10K": "10 公里",
        HALF_MARATHON: "半程馬拉松",
        MARATHON: "馬拉松",
      },
      outcomes: { FINISH: "完賽", IMPROVE: "進階", TARGET: "挑戰" },
      foundation: "零基礎入門",
      weeks: "週",
      runs: "每週 {count} 次跑步",
    } as const;
  }
  if (normalized.startsWith("zh")) {
    return {
      distances: {
        "5K": "5 公里",
        "10K": "10 公里",
        HALF_MARATHON: "半程马拉松",
        MARATHON: "马拉松",
      },
      outcomes: { FINISH: "完赛", IMPROVE: "进阶", TARGET: "挑战" },
      foundation: "零基础入门",
      weeks: "周",
      runs: "每周 {count} 次跑步",
    } as const;
  }
  if (normalized.startsWith("ja")) {
    return {
      distances: {
        "5K": "5K",
        "10K": "10K",
        HALF_MARATHON: "ハーフマラソン",
        MARATHON: "マラソン",
      },
      outcomes: { FINISH: "完走", IMPROVE: "向上", TARGET: "目標" },
      foundation: "初心者向け",
      weeks: "週間",
      runs: "週{count}回",
    } as const;
  }
  return {
    distances: {
      "5K": "5K",
      "10K": "10K",
      HALF_MARATHON: "Half marathon",
      MARATHON: "Marathon",
    },
    outcomes: { FINISH: "Finish", IMPROVE: "Improve", TARGET: "Target" },
    foundation: "Beginner foundation",
    weeks: "weeks",
    runs: "{count} runs/week",
  } as const;
}

function templateOutcome(template: PlanTemplateDefinition) {
  if (template.outcome) return template.outcome;
  if (template.key === "RUN_5K_FIRST") return "FIRST" as const;
  if (template.key.includes("_FINISH")) return "FINISH" as const;
  if (template.key.includes("_IMPROVE")) return "IMPROVE" as const;
  return "TARGET" as const;
}

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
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
  const siteUrl = getSiteUrl();
  const t = await getTranslations({
    locale: lang,
    namespace: "runningPlanPages",
  });
  const copy = t.raw("collection") as PlanCollectionCopy;
  const seo = optimizeSeoText({
    locale: lang,
    context: "plan",
    title: copy.metaTitle,
    description: copy.metaDescription,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: copy.keywords,
    alternates: {
      canonical: `${siteUrl}${prefix}/plan`,
      languages: absoluteAlternatesForPath(siteUrl, "/plan"),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: `${siteUrl}${prefix}/plan`,
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
    },
  };
}

export default async function PlanCollectionPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const appUrl = `https://app.trainingload.ai/${lang}`;
  const pageUrl = `${siteUrl}${prefix}/plan`;

  const [t, tHubs, tIntro, rpeCopy] = await Promise.all([
    getTranslations({ locale: lang, namespace: "runningPlanPages" }),
    getTranslations({ locale: lang, namespace: "endurancePlanHubs" }),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
    getRpeScaleContent(lang),
  ]);

  const copy = t.raw("collection") as ExtendedPlanCollectionCopy;
  const hubCollection = tHubs.raw("collection") as EndurancePlanHubCollection;
  const hubs = endurancePlanHubSlugs.map((slug) =>
    normalizeEndurancePlanHub(
      tHubs.raw(`pages.${slug}`) as EndurancePlanHub,
      slug,
    ),
  );
  const triathlonHubCard =
    lang === "en"
      ? ((
          await getTranslations({
            locale: "en",
            namespace: "triathlonTrainingPlan.reciprocalLinks",
          })
        ).raw("planHubCard") as {
          badge: string;
          meta: string;
          title: string;
          description: string;
          cta: string;
        })
      : null;

  const labels = catalogLabels(lang);
  const templateLocale = normalizePlanTemplateLocale(lang);
  const plans = RUN_PLAN_TEMPLATES.map((template) => {
    const variant = getPlanTemplateVariant(template);
    if (!variant) throw new Error(`Missing public variant: ${template.key}`);
    const resolvedOutcome = templateOutcome(template);
    const isFoundation = resolvedOutcome === "FIRST";
    const outcome = isFoundation
      ? labels.foundation
      : labels.outcomes[resolvedOutcome as keyof typeof labels.outcomes];
    return {
      key: template.key,
      slug: template.slug,
      templateSlug: template.slug,
      goal: template.goal,
      distance: isFoundation ? "Couch to 5K" : labels.distances[template.goal],
      outcome,
      weeks: `${variant.periodWeeks} ${labels.weeks}`,
      weeklyVolume: labels.runs.replace(
        "{count}",
        String(variant.trainingDaysPerWeek),
      ),
      title: template.copy[templateLocale].title,
      description: template.copy[templateLocale].description,
      routePath: PUBLIC_PLAN_ROUTES[template.key],
    };
  });
  const foundationPlan = plans.find((plan) => plan.key === "RUN_5K_FIRST")!;
  const planGroups = (["5K", "10K", "HALF_MARATHON", "MARATHON"] as const).map(
    (goal) => ({
      goal,
      title: labels.distances[goal],
      plans: plans.filter(
        (plan) => plan.goal === goal && plan.key !== "RUN_5K_FIRST",
      ),
    }),
  );
  const displayGroups = [
    { goal: "FOUNDATION", title: "Couch to 5K", plans: [foundationPlan] },
    ...planGroups,
  ];

  const compareTableToggle =
    copy.compareTableToggle ?? "Compare all 12 plans in a quick table";
  const otherSportsJump = copy.otherSportsJump ?? "Cycling / Tri / Swim";

  const jsonLd = schemaGraph([
    {
      "@type": "CollectionPage",
      "@id": schemaId(pageUrl, "webpage"),
      name: copy.metaTitle.replace(" | Trainingload.ai", ""),
      description: copy.metaDescription,
      url: pageUrl,
      inLanguage: schemaLanguage(lang),
    },
    itemListSchema({
      id: schemaId(pageUrl, "plans"),
      items: [
        ...plans.map((plan) => ({
          name: plan.title,
          description: plan.description,
          url: `${siteUrl}${prefix}${plan.routePath}`,
        })),
        ...hubs.map((hub) => ({
          name: hub.cardTitle,
          description: hub.cardDescription,
          url: `${siteUrl}${prefix}${hub.routePath}`,
        })),
      ],
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: t("labels.home"), item: `${siteUrl}${prefix}/` },
        { name: t("labels.plans"), item: pageUrl },
      ],
    }),
    ...(copy.faq?.length
      ? [
          {
            "@type": "FAQPage",
            "@id": schemaId(pageUrl, "faq"),
            url: `${pageUrl}#faq`,
            inLanguage: schemaLanguage(lang),
            mainEntity: copy.faq.map(([question, answer]) => ({
              "@type": "Question",
              name: question,
              acceptedAnswer: {
                "@type": "Answer",
                text: answer,
              },
            })),
          },
        ]
      : []),
  ]);

  return (
    <div data-plan-page="true" className={styles.page}>
      <JsonLd id="plan-collection-structured-data" data={jsonLd} />

      {/* Module 1: Centered Feathered Contour Hero (1:1 aligned with /features) + Single-Row Distance Jump Strip */}
      <header className={styles.heroHeader} data-plan-section="hero">
        <div className={`${styles.bleed} ${styles.heroBanner}`}>
          <HeroContourBackdrop />
          <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-4 pb-3 text-center sm:px-6 sm:pt-9 sm:pb-5">
            <nav
              aria-label={t("labels.plans")}
              className="mb-2 flex flex-wrap items-center justify-center gap-1.5 text-caption font-medium text-muted-foreground sm:mb-3"
            >
              <Link
                href={withLocalePath(lang, "/")}
                className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {t("labels.home")}
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-foreground">{t("labels.plans")}</span>
            </nav>

            <h1 className={styles.heroTitle}>{copy.title}</h1>

            <div className={styles.heroSubtitleWrap}>
              <ToolIntroToggle
                align="center"
                className={styles.heroSubtitle}
                expandLabel={tIntro("expand")}
                collapseLabel={tIntro("collapse")}
              >
                {copy.subtitle}
              </ToolIntroToggle>
            </div>

            <div
              className={`${styles.balancedWrap} mt-5 items-center justify-center gap-2.5 sm:mt-7 sm:gap-3`}
            >
              <TrackedLink
                href="#running-plans"
                eventName="plan_catalog_jump"
                eventProperties={{ slug: "plan-hub", cta_location: "hero" }}
                data-testid="plan-hero-primary-cta"
                className={styles.primaryButton}
              >
                <span>{copy.primary}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </TrackedLink>
              <TrackedLink
                href="#ai-adjustment"
                eventName="plan_ai_explainer_jump"
                eventProperties={{
                  slug: "plan-hub",
                  target: "#ai-adjustment",
                  cta_location: "hero",
                }}
                data-testid="plan-hero-secondary-cta"
                className={styles.secondaryButton}
              >
                <span>{copy.secondary}</span>
              </TrackedLink>
            </div>
          </div>
        </div>

        <div className={`${styles.shell} relative z-10 mt-8 sm:mt-10`}>
          <nav
            aria-label={copy.groupTitle}
            className={styles.jumpStripWrap}
            data-testid="plan-jump-strip"
          >
            <div className={styles.jumpStrip}>
              {displayGroups.map((group) => (
                <a
                  key={group.goal}
                  href={`#plan-group-section-${group.goal}`}
                  className={styles.jumpPill}
                >
                  {group.title}
                </a>
              ))}
              <a href="#cycling-triathlon-hubs" className={styles.jumpPill}>
                {otherSportsJump}
              </a>
            </div>
          </nav>
        </div>
      </header>

      {/* Module 2: Iron-Rule Preserved 01-05 Running Plan Watermark Matrix + Collapsible 12-Row Quick Reference Table */}
      <section
        id="running-plans"
        data-plan-section="running-plans"
        className={styles.runningSection}
      >
        <div className={styles.wideShell}>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
            <div className="max-w-2xl">
              <h2 className={styles.sectionTitle}>{copy.groupTitle}</h2>
              <p className={styles.sectionCopy}>{copy.groupSubtitle}</p>
            </div>
          </div>

          <div className="mt-10 space-y-14 sm:mt-12">
            {displayGroups.map((group, groupIndex) => (
              <section
                key={group.goal}
                id={`plan-group-section-${group.goal}`}
                aria-labelledby={`plan-group-${group.goal}`}
                className="scroll-mt-24 grid gap-5 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10"
              >
                <header className="lg:sticky lg:top-24 lg:self-start">
                  <div className="text-xs font-bold tabular-nums text-foreground/70">
                    {String(groupIndex + 1).padStart(2, "0")}
                  </div>
                  <h3
                    id={`plan-group-${group.goal}`}
                    className="font-display mt-2 text-2xl font-bold tracking-[-0.02em] text-foreground"
                  >
                    {group.title}
                  </h3>
                  <div className="mt-2 text-sm text-muted-foreground">
                    {group.plans.length} · {t("labels.runningPlan")}
                  </div>
                </header>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {group.plans.map((plan) => (
                    <article
                      key={plan.slug}
                      data-plan-card="running"
                      className={`${styles.planCard} ${
                        group.goal === "FOUNDATION"
                          ? styles.planCardFoundation
                          : styles.planCardStandard
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={styles.planWatermark}
                      >
                        {group.title}
                      </span>
                      <div className="relative flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-control bg-card px-2.5 py-1 text-xs font-bold ${
                            group.goal === "FOUNDATION"
                              ? "text-brand-text"
                              : "text-foreground"
                          }`}
                        >
                          {plan.outcome}
                        </span>
                        <span className="rounded-control bg-card/80 px-2.5 py-1 text-xs font-semibold text-muted-foreground dark:bg-card/70">
                          {plan.weeks}
                        </span>
                      </div>
                      <h4 className="relative mt-5 text-lg font-bold leading-6 tracking-[-0.015em] text-foreground sm:mt-6 sm:text-xl sm:leading-7">
                        {plan.title}
                      </h4>
                      <p className="relative mt-2 line-clamp-3 text-[13px] leading-5 text-muted-foreground sm:mt-3 sm:line-clamp-4 sm:text-sm sm:leading-6">
                        {plan.description}
                      </p>
                      <dl className="relative mt-auto grid grid-cols-2 gap-2 pt-4 text-xs sm:pt-6">
                        <div className="rounded-control bg-card/85 p-2.5 dark:bg-card/75 sm:p-3">
                          <dt className="flex items-center gap-1.5 text-muted-foreground">
                            <Clock3
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            {t("labels.timeline")}
                          </dt>
                          <dd className="mt-1.5 font-semibold text-foreground tabular-nums">
                            {plan.weeks}
                          </dd>
                        </div>
                        <div className="rounded-control bg-card/85 p-2.5 dark:bg-card/75 sm:p-3">
                          <dt className="flex items-center gap-1.5 text-muted-foreground">
                            <CalendarDays
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            {t("labels.volume")}
                          </dt>
                          <dd className="mt-1.5 font-semibold text-foreground tabular-nums">
                            {plan.weeklyVolume}
                          </dd>
                        </div>
                      </dl>
                      <div className="relative mt-3 grid grid-cols-[minmax(0,1.28fr)_minmax(0,0.88fr)] gap-2">
                        <TrackedLink
                          href={`${prefix}${plan.routePath}`}
                          eventName="plan_card_click"
                          eventProperties={{
                            distance: plan.distance,
                            level: plan.outcome,
                            slug: plan.slug,
                          }}
                          className="inline-flex h-10 min-w-0 items-center justify-center rounded-control bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="truncate">{copy.cardPrimary}</span>
                          <ArrowRight
                            aria-hidden="true"
                            className="ml-1.5 size-3.5 shrink-0"
                          />
                        </TrackedLink>
                        <TrackedLink
                          href={`${appUrl}/plans/templates/${plan.templateSlug}`}
                          eventName="plan_personalize_click"
                          eventProperties={{
                            slug: plan.slug,
                            cta_location: "hub_card",
                          }}
                          className="inline-flex h-10 min-w-0 items-center justify-center rounded-control bg-card px-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="truncate">{copy.cardSecondary}</span>
                        </TrackedLink>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>

          {/* Collapsible 12-Plan Parameter Quick Reference Table (closed by default; full <table> & links preserved in SSR DOM) */}
          <div className="mt-12">
            <details
              className={styles.compareDetails}
              data-testid="plan-compare-table-details"
              data-plan-card="compare-details"
            >
              <summary className={styles.compareSummary}>
                <span className="inline-flex items-center gap-2.5">
                  <Table2
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span>{compareTableToggle}</span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={styles.compareChevron}
                />
              </summary>
              <ScrollableRegion
                label={copy.groupSubtitle}
                className={styles.compareTableWrap}
              >
                <table className={styles.compareTable}>
                  <caption className="sr-only">{copy.groupSubtitle}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("labels.level")}</th>
                      <th scope="col">{t("labels.timeline")}</th>
                      <th scope="col">{t("labels.runningPlan")}</th>
                      <th scope="col">{t("labels.volume")}</th>
                      <th scope="col">
                        <span className="sr-only">{copy.cardPrimary}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th
                        colSpan={5}
                        scope="rowgroup"
                        className="px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.12em] text-brand-text"
                      >
                        Couch to 5K
                      </th>
                    </tr>
                    <tr className="bg-card">
                      <th
                        scope="row"
                        className="rounded-l-control px-4 py-3.5 font-semibold text-foreground"
                      >
                        {foundationPlan.outcome}
                      </th>
                      <td className="px-4 py-3.5 text-muted-foreground tabular-nums">
                        {foundationPlan.weeks}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-foreground/90">
                        {foundationPlan.title}
                      </td>
                      <td className="px-4 py-3.5 text-muted-foreground tabular-nums">
                        {foundationPlan.weeklyVolume}
                      </td>
                      <td className="rounded-r-control px-4 py-3.5 text-right">
                        <TrackedLink
                          href={`${prefix}${foundationPlan.routePath}`}
                          eventName="plan_card_click"
                          eventProperties={{
                            distance: foundationPlan.distance,
                            level: foundationPlan.outcome,
                            slug: foundationPlan.slug,
                            layout: "comparison",
                          }}
                          className="font-semibold text-foreground underline-offset-4 hover:underline"
                        >
                          {copy.cardPrimary}
                        </TrackedLink>
                      </td>
                    </tr>
                    {planGroups.flatMap((group) => [
                      <tr
                        key={`${group.goal}-heading`}
                        className="bg-transparent"
                      >
                        <th
                          colSpan={5}
                          scope="rowgroup"
                          className="px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground"
                        >
                          {group.title}
                        </th>
                      </tr>,
                      ...group.plans.map((plan) => (
                        <tr key={plan.slug} className="bg-card">
                          <th
                            scope="row"
                            className="rounded-l-control px-4 py-3.5 font-semibold text-foreground"
                          >
                            {plan.outcome}
                          </th>
                          <td className="px-4 py-3.5 text-muted-foreground tabular-nums">
                            {plan.weeks}
                          </td>
                          <td className="px-4 py-3.5 font-medium text-foreground/90">
                            {plan.title}
                          </td>
                          <td className="px-4 py-3.5 text-muted-foreground tabular-nums">
                            {plan.weeklyVolume}
                          </td>
                          <td className="rounded-r-control px-4 py-3.5 text-right">
                            <TrackedLink
                              href={`${prefix}${plan.routePath}`}
                              eventName="plan_card_click"
                              eventProperties={{
                                distance: plan.distance,
                                level: plan.outcome,
                                slug: plan.slug,
                                layout: "comparison",
                              }}
                              className="font-semibold text-foreground underline-offset-4 hover:underline"
                            >
                              {copy.cardPrimary}
                            </TrackedLink>
                          </td>
                        </tr>
                      )),
                    ])}
                  </tbody>
                </table>
              </ScrollableRegion>
            </details>
          </div>
        </div>
      </section>

      {/* Module 3: Cycling, Swimming & Triathlon Planning Hubs + Lightweight RPE Guide Strip */}
      <section
        id="cycling-triathlon-hubs"
        data-plan-section="endurance-hubs"
        className={styles.section}
      >
        <div className={styles.wideShell}>
          <div className="max-w-2xl">
            <h2 className={styles.sectionTitle}>{hubCollection.title}</h2>
            <p className={styles.sectionCopy}>{hubCollection.subtitle}</p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {triathlonHubCard ? (
              <TrackedLink
                href="/triathlon-training-plan"
                eventName="plan_card_click"
                eventProperties={{
                  distance: "Triathlon",
                  level: "hub",
                  slug: "triathlon-training-plan",
                  layout: "hub",
                }}
                data-plan-card="hub"
                className={`${styles.hubCard} group md:col-span-2`}
              >
                <span aria-hidden="true" className={styles.hubWatermark}>
                  TRI
                </span>
                <div className="relative flex flex-wrap items-center gap-2.5 text-xs font-semibold text-muted-foreground">
                  <Workflow
                    aria-hidden="true"
                    className="size-4 text-foreground"
                  />
                  <span className="text-brand-text">
                    {triathlonHubCard.badge}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{triathlonHubCard.meta}</span>
                </div>
                <h3 className="relative mt-4 text-xl font-bold tracking-[-0.015em] text-foreground">
                  {triathlonHubCard.title}
                </h3>
                <p className="relative mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                  {triathlonHubCard.description}
                </p>
                <span className="relative mt-auto inline-flex items-center gap-1.5 pt-6 text-xs font-semibold text-foreground">
                  <span>{triathlonHubCard.cta}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground"
                  />
                </span>
              </TrackedLink>
            ) : null}

            {hubs.map((hub) => {
              const HubIcon =
                hub.appIntent === "cycling"
                  ? Bike
                  : hub.appIntent === "swimming"
                    ? Waves
                    : Workflow;
              return (
                <TrackedLink
                  key={hub.slug}
                  href={`${prefix}${hub.routePath}`}
                  eventName="plan_card_click"
                  eventProperties={{
                    distance: hub.sport,
                    level: "hub",
                    slug: hub.slug,
                    layout: "hub",
                  }}
                  data-plan-card="hub"
                  className={`${styles.hubCard} group`}
                >
                  <span aria-hidden="true" className={styles.hubWatermark}>
                    {HUB_WATERMARK[hub.slug]}
                  </span>
                  <div className="relative flex items-center gap-2.5 text-xs font-semibold text-muted-foreground">
                    <HubIcon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-foreground"
                    />
                    <span className="tabular-nums">{hub.cardMeta}</span>
                  </div>
                  <h3 className="relative mt-4 text-xl font-bold tracking-[-0.015em] text-foreground">
                    {hub.cardTitle}
                  </h3>
                  <p className="relative mt-2 text-sm leading-6 text-muted-foreground">
                    {hub.cardDescription}
                  </p>
                  <span className="relative mt-auto inline-flex items-center gap-1.5 pt-6 text-xs font-semibold text-foreground">
                    <span>{hubCollection.cardCta}</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground"
                    />
                  </span>
                </TrackedLink>
              );
            })}
          </div>

          {/* Borderless lightweight RPE Subjective Effort guide strip */}
          <div
            data-plan-card="rpe-strip"
            className={`${styles.rpeStrip} mt-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between md:gap-8`}
          >
            <div className="flex items-start gap-3.5">
              <BookOpenCheck
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-foreground"
              />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-foreground">
                  {rpeCopy.shortTitle}
                </h3>
                <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                  {rpeCopy.directAnswer}
                </p>
              </div>
            </div>
            <TrackedLink
              href={`${prefix}/rpe-scale`}
              eventName="rpe_guide_click"
              eventProperties={{ source: "plan_hub" }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-control px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:self-center"
            >
              <span>{rpeCopy.primaryCta}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </TrackedLink>
          </div>
        </div>
      </section>

      {/* Module 4: 40/60 Visual-First Split — Free Schedules × AI Coach Reality Adjustment */}
      <section
        id="ai-adjustment"
        data-plan-section="ai-adjustment"
        className={styles.section}
      >
        <div className={styles.wideShell}>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.08fr)] lg:items-center lg:gap-16">
            <div className="min-w-0">
              <h2 className={styles.sectionTitle}>{copy.differenceTitle}</h2>
              <ol className="mt-8 divide-y divide-divider">
                {copy.differences.map(([title, text], index) => (
                  <li
                    key={title}
                    className="flex gap-4 py-5 first:pt-0 last:pb-0"
                  >
                    <span className="mt-0.5 font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-foreground">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                        {text}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <PlanWorkflowStage lang={lang} />
          </div>
        </div>
      </section>

      {/* Module 5: Frameless Centered Narrow FAQ (1:1 unified with /features) */}
      {copy.faq?.length ? (
        <section
          id="faq"
          data-plan-section="faq"
          aria-labelledby="plan-faq-heading"
          className={styles.faqSection}
        >
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <div className="text-center">
              <h2 id="plan-faq-heading" className={styles.sectionTitle}>
                {copy.faqTitle}
              </h2>
              {copy.faqSubtitle ? (
                <p className="mx-auto mt-3 max-w-2xl text-sm leading-7 text-muted-foreground sm:text-base">
                  {copy.faqSubtitle}
                </p>
              ) : null}
            </div>

            <div className={`${styles.faqList} mt-10`} data-testid="plan-faq-list">
              {copy.faq.map(([question, answer]) => (
                <details key={question}>
                  <summary>
                    <span>{question}</span>
                    <Plus className="size-5 shrink-0" aria-hidden="true" />
                  </summary>
                  <div className={styles.faqAnswer}>
                    <p>{answer}</p>
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

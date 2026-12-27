import type { Metadata } from "next";
import { i18n } from "@/lib/i18n";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  PaceIcon,
  RideIcon,
  RunIcon,
  SwimIcon,
} from "@/components/icons/client-icons";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  absoluteAlternatesForPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import layout from "@/components/calculators/tool-page.module.css";
import {
  ToolCard,
  ToolFaqSection,
  ToolHowToSection,
  ToolJumpNav,
  ToolPageMain,
  ToolRelatedLinks,
  ToolSection,
} from "@/components/ToolPageLayout";
import { TopographicPageHero } from "@/components/TopographicPageHero";
import { TrackedLink } from "@/components/TrackedLink";
import { ArrowRight } from "lucide-react";
import {
  breadcrumbSchema,
  faqPageSchema,
  howToSchema,
  normalizeFaqItems,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webPageSchema,
} from "@/lib/seo-schema";

const PATH = "/brick-workout";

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
  const pageUrl = `${siteUrl}${prefix}${PATH}`;
  const t = await getTranslations({
    locale: lang,
    namespace: "brickWorkout.metadata",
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
    robots: robotsForPublicPath(lang, "/brick-workout"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, PATH),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
    },
  };
}

export default async function BrickWorkoutPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const siteUrl = getSiteUrl();
  const prefix = localePrefix(lang);
  const tPage = await getTranslations({
    locale: lang,
    namespace: "brickWorkout.page",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const tCommon = await getTranslations({
    locale: lang,
    namespace: "commonLinks",
  });
  const t = await getTranslations({
    locale: lang,
    namespace: "brickWorkout.jsonLd",
  });
  const triathlonHubLabel =
    lang === "en"
      ? (
          await getTranslations({
            locale: "en",
            namespace: "triathlonTrainingPlan.reciprocalLinks",
          })
        )("brickWorkout")
      : null;

  const pageFaq = normalizeFaqItems(tPage.raw("faq"));
  const ui = tPage.raw("ui") as {
    badge: string;
    primary: string;
    plan: string;
    jump: Record<string, string>;
    related: string;
    visual: { signal: string; bike: string; run: string };
  };
  const formats = tPage.raw("sections.formats.cards") as Array<{
    title: string;
    body: string;
  }>;
  const loadNotes = tPage.raw("sections.load.items") as string[];
  const formatIcons = [RideIcon, RunIcon, SwimIcon, PaceIcon];
  const appCreateUrl = `https://app.trainingload.ai/${lang}/plans/create?source=brick-workout&sport=triathlon&placement=hero_secondary`;

  const howToSteps = [
    {
      name: tPage("howTo.steps.purpose.title"),
      text: tPage("howTo.steps.purpose.body"),
    },
    {
      name: tPage("howTo.steps.format.title"),
      text: tPage("howTo.steps.format.body"),
    },
    {
      name: tPage("howTo.steps.load.title"),
      text: tPage("howTo.steps.load.body"),
    },
  ];

  const pageUrl = `${siteUrl}${prefix}${PATH}`;
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("name"),
      description: t("description"),
      lang,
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
        { name: t("breadcrumb.plans"), item: `${siteUrl}${prefix}/plan` },
        { name: t("name"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(pageFaq),
    }),
  ]);

  return (
    <ToolPageMain maxWidth="max-w-7xl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <TopographicPageHero
        bleed
        badge={ui.badge}
        title={tPage("title")}
        subtitle={tPage("subtitle")}
        expandLabel={tIntro("expand")}
        collapseLabel={tIntro("collapse")}
      >
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <TrackedLink
            href="#what-is"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            eventName="marketing_cta_clicked"
            eventProperties={{
              href: "#what-is",
              label: ui.primary,
              location: "tool_hero",
            }}
          >
            {ui.primary}
            <ArrowRight className="size-4" aria-hidden />
          </TrackedLink>
          <TrackedLink
            href={appCreateUrl}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-secondary px-5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            eventName="marketing_cta_clicked"
            eventProperties={{
              href: appCreateUrl,
              label: ui.plan,
              location: "tool_hero",
            }}
          >
            {ui.plan}
          </TrackedLink>
        </div>
      </TopographicPageHero>

      <ToolJumpNav
        links={[
          { href: "#what-is", label: ui.jump.whatIs },
          { href: "#formats", label: ui.jump.formats },
          { href: "#load", label: ui.jump.load },
          { href: "#how-to", label: ui.jump.howTo },
          { href: "#faq", label: ui.jump.faq },
          { href: "#related", label: ui.jump.related },
        ]}
      />

      <ToolSection
        id="what-is"
        title={tPage("sections.answer.title")}
        description={tPage("sections.answer.description")}
      >
        <ToolCard className="space-y-3">
          <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            {tPage("sections.answer.body")}
          </p>
          <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            {tPage("sections.answer.why")}
          </p>
        </ToolCard>
      </ToolSection>

      <ToolSection
        id="formats"
        title={tPage("sections.formats.title")}
        description={tPage("sections.formats.description")}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {formats.map((card, index) => {
            const Icon = formatIcons[index] ?? RideIcon;
            return (
              <ToolCard key={card.title} className="space-y-2">
                <div className="flex items-center gap-2">
                  <Icon className="size-4 text-emerald-600 dark:text-emerald-300" />
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                    {card.title}
                  </h3>
                </div>
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {card.body}
                </p>
              </ToolCard>
            );
          })}
        </div>
      </ToolSection>

      <ToolSection
        id="load"
        title={tPage("sections.load.title")}
        description={tPage("sections.load.description")}
      >
        <ToolCard>
          <ul className="space-y-3">
            {loadNotes.map((item) => (
              <li
                key={item}
                className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300"
              >
                {item}
              </li>
            ))}
          </ul>
        </ToolCard>
      </ToolSection>

      <ToolHowToSection
        title={tPage("howTo.title")}
        steps={[
          {
            title: tPage("howTo.steps.purpose.title"),
            body: tPage("howTo.steps.purpose.body"),
          },
          {
            title: tPage("howTo.steps.format.title"),
            body: tPage("howTo.steps.format.body"),
          },
          {
            title: tPage("howTo.steps.load.title"),
            body: tPage("howTo.steps.load.body"),
          },
        ]}
      />

      <ToolFaqSection id="faq" title={tPage("faqTitle")} items={pageFaq} />

      <div id="related" className="scroll-mt-24">
        <ToolRelatedLinks
          title={ui.related}
          links={[
            ...(triathlonHubLabel
              ? [
                  {
                    href: "/triathlon-training-plan",
                    label: triathlonHubLabel,
                  },
                ]
              : []),
            {
              href: `${prefix}/olympic-triathlon-training-plan`,
              label: tCommon("olympicTriathlonTrainingPlanAction"),
            },
            {
              href: `${prefix}/ironman-70-3-training-plan`,
              label: tCommon("ironman703TrainingPlanAction"),
            },
            {
              href: `${prefix}/workout-editor`,
              label: tCommon("workoutEditorAction"),
            },
            {
              href: `${prefix}/tss-calculator`,
              label: tCommon("tssCalculatorAction"),
            },
            {
              href: `${prefix}/training-load-calculator`,
              label: tCommon("trainingLoadCalculatorAction"),
            },
            {
              href: `${prefix}/ftp-calculator`,
              label: tCommon("ftpCalculatorAction"),
            },
          ]}
        />
      </div>

      <div className={layout.bleed}>
        <CalculatorPromo
          lang={lang}
          namespace="toolExperience.plans.promo"
          toolId="brick_workout"
          destination="plan_create"
          appHref={`https://app.trainingload.ai/${lang}/plans/create?source=brick-workout&sport=triathlon&from=docs-tool&tool=brick_workout&cta=tool_footer&placement=final`}
        />
      </div>
    </ToolPageMain>
  );
}

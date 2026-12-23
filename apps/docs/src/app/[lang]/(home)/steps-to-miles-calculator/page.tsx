import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  isEnglishOnlyIndexedPath,
  isLocaleAllowedForPath,
  localePrefix,
  robotsForPublicPath,
  withLocalePath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { HOME_OPEN_GRAPH_IMAGE_PATH } from "@/lib/social-metadata";
import { StepsToMilesClient, type StepsToMilesClientCopy } from "./client";
import styles from "./steps-to-miles-calculator.module.css";

const ROUTE_PATH = "/steps-to-miles-calculator";

const COPY = {
  title: "Steps to Miles Calculator — Distance by Height, Pace & Calories",
  description:
    "Convert steps to miles or kilometers using your height, walking or running pace, and custom stride length. Includes time, calorie burn, and 5,000–20,000 step charts.",
  h1: "Steps to Miles Calculator",
  subtitle:
    "Convert any step count into miles and kilometers based on your height, step length, and whether you are walking, using a walking pad, jogging, or running—plus estimated time and calorie burn.",
  home: "Home",
  tools: "Tools",
  faqTitle: "Steps to Miles FAQ",
  faqs: [
    {
      question: "How many miles is 5,000 steps?",
      answer:
        "For most adults, walking 5,000 steps equals roughly 2.0 to 2.5 miles (3.2 to 4.0 km). A 5'4\" walker averages about 2.1 miles, while a 5'9\" walker averages about 2.3 miles. Running 5,000 steps covers roughly 3.0 to 3.6 miles because running strides are longer.",
    },
    {
      question: "How many steps are in a mile?",
      answer:
        "Most adults take between 2,000 and 2,500 steps to walk one mile, depending on height and walking speed. Running one mile typically takes 1,400 to 1,750 steps because each stride covers more ground.",
    },
    {
      question: "How do I measure my exact step length?",
      answer:
        "Walk 20 normal steps along a straight, measured hallway or track, measure the total distance in inches or centimeters, and divide by 20. Enter that number in Custom mode above for the most accurate conversion.",
    },
    {
      question: "Why does my iPhone or watch show a different mile total?",
      answer:
        "Phones and GPS watches estimate indoor steps using your profile height and wrist or pocket motion. When walking on an under-desk treadmill or holding a handrail, arm swing drops and wrist trackers often undercount steps.",
    },
    {
      question: "How many calories do 5,000 steps burn?",
      answer:
        "For a 160 lb (about 73 kg) adult walking at 3.0 mph, 5,000 steps burns roughly 190–210 total calories (about 140–155 net calories above rest), depending on step length. Body weight, pace, and terrain change the estimate.",
    },
    {
      question: "How long does it take to walk 5,000 steps?",
      answer:
        "At a typical everyday walking speed of 3.0 mph (105–115 steps per minute), 5,000 steps takes about 40 to 50 minutes. On a 2.5 mph walking pad it takes closer to 50–55 minutes, while a brisk 3.8 mph walk takes around 35 minutes.",
    },
  ],
  relatedTitle: "Related Guides & Calculators",
  related: [
    [
      "/walking-calorie-calculator",
      "Walking Calorie Calculator — By Time, Distance, Steps & Grade",
    ],
    [
      "/blog/how-many-steps-in-a-mile",
      "How Many Steps in a Mile? Walking & Running Charts",
    ],
    [
      "/blog/how-many-miles-is-10000-steps",
      "How Many Miles Is 10,000 Steps? Distance, Time & Calories",
    ],
    [
      "/blog/how-many-miles-is-5000-steps",
      "How Many Miles Is 5,000 Steps? Full Guide",
    ],
    [
      "/running-pace-calculator",
      "Calculate running pace from time and distance",
    ],
    [
      "/zone-2-heart-rate-calculator",
      "Calculate Zone 2 from max HR, LTHR, or age",
    ],
    ["/couch-to-5k-training-plan", "Free 9-Week Couch to 5K Training Plan"],
    ["/vo2-max-calculator", "Estimate VO2 Max for load readiness"],
  ] as const,
};

type LocalizedRelatedLink = {
  href: string;
  label: string;
};

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "ja" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, ROUTE_PATH)) notFound();

  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, ROUTE_PATH);
  const ogImageUrl = `${siteUrl}${HOME_OPEN_GRAPH_IMAGE_PATH}`;

  if (lang === "ja") {
    const tMeta = await getTranslations({
      locale: "ja",
      namespace: "stepsToMilesCalculator.metadata",
    });
    const keywordsRaw = tMeta.raw("keywords");
    const keywords = Array.isArray(keywordsRaw)
      ? keywordsRaw.filter((item): item is string => typeof item === "string")
      : undefined;
    const seo = optimizeSeoText({
      locale: "ja",
      context: "calculator",
      title: tMeta("title"),
      description: tMeta("description"),
      optimizeShortDescription: false,
    });

    return {
      title: seo.title,
      description: seo.description,
      keywords,
      robots: robotsForPublicPath(lang, ROUTE_PATH),
      alternates: {
        canonical: pageUrl,
        languages: absoluteAlternatesForPath(siteUrl, ROUTE_PATH),
      },
      openGraph: {
        title: seo.title,
        description: seo.description,
        type: "website",
        locale: openGraphLocale("ja"),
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

  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: COPY.title,
    description: COPY.description,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: [
      "steps to miles calculator",
      "steps to miles",
      "how many miles is 5000 steps",
      "how many steps in a mile",
      "steps to km calculator",
      "stride length calculator",
    ],
    robots: robotsForPublicPath(lang, ROUTE_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, ROUTE_PATH),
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

export default async function StepsToMilesCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocaleAllowedForPath(lang, ROUTE_PATH)) notFound();
  setRequestLocale(lang);
  const prefix = localePrefix(lang);
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, ROUTE_PATH);
  const appId = schemaId(pageUrl, "app");

  if (lang === "ja") {
    const tRoot = await getTranslations({
      locale: "ja",
      namespace: "stepsToMilesCalculator",
    });
    const tMeta = await getTranslations({
      locale: "ja",
      namespace: "stepsToMilesCalculator.metadata",
    });
    const tPage = await getTranslations({
      locale: "ja",
      namespace: "stepsToMilesCalculator.page",
    });

    const faqs = normalizeFaqItems(tPage.raw("faqs"));
    const schemaFaqs = normalizeSchemaFaqItems(faqs);
    const featureList = normalizeFeatureList(tPage.raw("schemaFeatureList"));
    const relatedRaw = tPage.raw("related");
    const relatedLinks: LocalizedRelatedLink[] = Array.isArray(relatedRaw)
      ? relatedRaw.filter(
          (item): item is LocalizedRelatedLink =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as LocalizedRelatedLink).href === "string" &&
            typeof (item as LocalizedRelatedLink).label === "string",
        )
      : [];
    const clientCopy = tRoot.raw("client") as StepsToMilesClientCopy;
    const homeHref = withLocalePath(lang, "/");
    const toolsHref = withLocalePath(lang, "/tools");

    const jsonLd = schemaGraph([
      webPageSchema({
        id: schemaId(pageUrl, "webpage"),
        url: pageUrl,
        name: tPage("h1"),
        description: tMeta("description"),
        lang: "ja",
        mainEntityId: appId,
      }),
      webApplicationSchema({
        id: appId,
        url: pageUrl,
        name: tPage("h1"),
        applicationCategory: "HealthApplication",
        description: tMeta("description"),
        featureList,
      }),
      breadcrumbSchema({
        id: schemaId(pageUrl, "breadcrumb"),
        items: [
          { name: tPage("home"), item: absoluteLocalizedUrl(siteUrl, lang, "/") },
          {
            name: tPage("tools"),
            item: absoluteLocalizedUrl(siteUrl, lang, "/tools"),
          },
          { name: tPage("h1"), item: pageUrl },
        ],
      }),
      faqPageSchema({
        id: schemaId(pageUrl, "faq"),
        mainEntity: schemaFaqs,
      }),
    ]);

    return (
      <div className={styles.page} lang="ja">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <div className={styles.shell}>
          <div className={styles.stack}>
            <header className={styles.header}>
              <nav aria-label="パンくずリスト" className={styles.breadcrumb}>
                <a href={homeHref}>{tPage("home")}</a>
                <span aria-hidden>/</span>
                <a href={toolsHref}>{tPage("tools")}</a>
                <span aria-hidden>/</span>
                <span>{tPage("h1")}</span>
              </nav>
              <h1 className={styles.heroTitle}>{tPage("h1")}</h1>
              <p className={styles.heroSubtitle}>{tPage("subtitle")}</p>
            </header>

            <StepsToMilesClient
              lang="ja"
              blog5kHref={withLocalePath("ja", "/walking-calorie-calculator")}
              localizedCopy={clientCopy}
            />

            <section
              className={styles.section}
              aria-labelledby="steps-method-title"
            >
              <h2 id="steps-method-title" className={styles.sectionTitle}>
                {tPage("methodTitle")}
              </h2>
              <p className={styles.sectionLead}>{tPage("methodLead")}</p>
            </section>

            <section id="faq" className={styles.section}>
              <h2 className={styles.sectionTitle}>{tPage("faqTitle")}</h2>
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
                  </ToolFaqItem>
                ))}
              </div>
            </section>

            <section id="related" className={styles.section}>
              <h2 className={styles.sectionTitle}>{tPage("relatedTitle")}</h2>
              <div className={styles.relatedGrid}>
                {relatedLinks.map((item) => (
                  <TrackedLink
                    key={item.href}
                    href={item.href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href: item.href,
                      label: item.label,
                      location: "steps_to_miles_related",
                    }}
                    className={styles.relatedCard}
                  >
                    <span>{item.label}</span>
                    <span aria-hidden>→</span>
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
          variant="recording"
        />
      </div>
    );
  }

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: COPY.h1,
      description: COPY.description,
      lang: "en",
      mainEntityId: appId,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: COPY.h1,
      applicationCategory: "HealthApplication",
      description: COPY.description,
      featureList: [
        "Convert steps to miles and kilometers by height or custom step length",
        "Reverse miles or kilometers to steps calculator",
        "Activity pace presets for walking pad, everyday walk, brisk walk, jogging, and running",
        "Estimated walking time, cadence, and MET-based total and net calories",
        "Personalized 1,000–20,000 step and height reference charts",
      ],
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: COPY.home, item: `${siteUrl}${prefix}/` },
        { name: COPY.tools, item: `${siteUrl}${prefix}/tools` },
        { name: COPY.h1, item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: COPY.faqs.map((item) => ({
        question: item.question,
        answer: item.answer,
      })),
    }),
  ]);

  return (
    <div className={styles.page} lang="en">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <a href={`${prefix}/`}>{COPY.home}</a>
              <span aria-hidden>/</span>
              <a href={`${prefix}/tools`}>{COPY.tools}</a>
              <span aria-hidden>/</span>
              <span>{COPY.h1}</span>
            </nav>
            <h1 className={styles.heroTitle}>{COPY.h1}</h1>
            <p className={styles.heroSubtitle}>{COPY.subtitle}</p>
          </header>

          <StepsToMilesClient
            blog5kHref={`${prefix}/blog/how-many-miles-is-5000-steps`}
          />

          <section
            className={styles.section}
            aria-labelledby="steps-method-title"
          >
            <h2 id="steps-method-title" className={styles.sectionTitle}>
              How these estimates work
            </h2>
            <p className={styles.sectionLead}>
              Height-based step lengths and pace adjustments are estimates; use
              a measured step length for a more personal distance estimate. Time
              assumes the selected constant speed. Calories use MET × body
              weight in kg × hours; net calories subtract resting energy. MET
              values follow the 2024 Adult Compendium for{" "}
              <a href="https://pacompendium.com/walking/">walking</a> and{" "}
              <a href="https://pacompendium.com/running/">running</a>. Walking
              pad mode assumes a level treadmill. These estimates do not account
              for individual fitness or incline.
            </p>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{COPY.faqTitle}</h2>
            <div className={styles.faqTwoCol}>
              {COPY.faqs.map((item) => (
                <ToolFaqItem
                  key={item.question}
                  question={
                    <h3 className={styles.faqQuestionHeading}>
                      {item.question}
                    </h3>
                  }
                >
                  <p>{item.answer}</p>
                </ToolFaqItem>
              ))}
            </div>
          </section>

          <section id="related" className={styles.section}>
            <h2 className={styles.sectionTitle}>{COPY.relatedTitle}</h2>
            <div className={styles.relatedGrid}>
              {COPY.related.map(([href, label]) => {
                const resolvedHref = isEnglishOnlyIndexedPath(href)
                  ? href
                  : `${prefix}${href}`;
                return (
                  <TrackedLink
                    key={href}
                    href={resolvedHref}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href: resolvedHref,
                      label,
                      location: "steps_to_miles_related",
                    }}
                    className={styles.relatedCard}
                  >
                    <span>{label}</span>
                    <span aria-hidden>→</span>
                  </TrackedLink>
                );
              })}
            </div>
          </section>
        </div>
      </div>
      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="runningPaceCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}

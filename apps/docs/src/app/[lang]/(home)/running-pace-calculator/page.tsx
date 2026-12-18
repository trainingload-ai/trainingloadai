import Link from "next/link";
import { paceBandLink } from "@/lib/pace-band-link";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  absoluteAlternatesForPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { TrackedLink } from "@/components/TrackedLink";
import { hasPaceReferences } from "./reference-locales";
import { RunningPaceCalculatorClient } from "./client";
import { RunningPaceAppPromo } from "./promo";
import { PaceEducation } from "./education";
import { readPaceCalculatorInputs } from "./share-inputs";
import styles from "./running-pace-calculator.module.css";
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
  const pageUrl = `${siteUrl}${prefix}/running-pace-calculator`;
  const ogImageUrl = `${siteUrl}/og/running-pace-calculator.png`;
  const t = await getTranslations({
    locale: lang,
    namespace: "runningPaceCalculator.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw) ? keywordsRaw : undefined;
  const seo = optimizeSeoText({
    locale: lang,
    context: "calculator",
    optimizeShortDescription: !hasPaceReferences(lang),
    title: t("title"),
    description: t("description"),
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, "/running-pace-calculator"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, "/running-pace-calculator"),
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

export default async function RunningPaceCalculatorPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  const initialInputs = readPaceCalculatorInputs(await searchParams, lang);
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const prefix = localePrefix(lang);
  const tPage = await getTranslations({
    locale: lang,
    namespace: "runningPaceCalculator.page",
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
    namespace: "runningPaceCalculator.jsonLd",
  });

  type RichFaqItem = {
    question: string;
    answer: string;
    bullets?: string[];
    link?: { label: string; href: string };
  };
  const pageFaq = normalizeFaqItems(tPage.raw("faq"));
  const rawFaqGroups = tPage.raw("faqGroups");
  const faqGroups: Array<{
    id: string;
    title: string;
    items: RichFaqItem[];
  }> = Array.isArray(rawFaqGroups)
    ? rawFaqGroups
        .filter(
          (group): group is { id: string; title: string; items: unknown } =>
            Boolean(group) &&
            typeof group === "object" &&
            typeof (group as { id?: unknown }).id === "string" &&
            typeof (group as { title?: unknown }).title === "string",
        )
        .map((group) => {
          const items = Array.isArray(group.items)
            ? group.items
                .filter(
                  (item): item is Record<string, unknown> =>
                    Boolean(item) &&
                    typeof item === "object" &&
                    typeof (item as { question?: unknown }).question ===
                      "string" &&
                    typeof (item as { answer?: unknown }).answer === "string",
                )
                .map((item) => {
                  const bullets = Array.isArray(item.bullets)
                    ? item.bullets.filter(
                        (b): b is string =>
                          typeof b === "string" && b.trim().length > 0,
                      )
                    : undefined;
                  const rawLink = item.link;
                  const link =
                    rawLink &&
                    typeof rawLink === "object" &&
                    typeof (rawLink as { label?: unknown }).label ===
                      "string" &&
                    typeof (rawLink as { href?: unknown }).href === "string"
                      ? {
                          label: (rawLink as { label: string }).label,
                          href: (rawLink as { href: string }).href,
                        }
                      : undefined;
                  return {
                    question: (item.question as string).trim(),
                    answer: (item.answer as string).trim(),
                    ...(bullets && bullets.length > 0 ? { bullets } : {}),
                    ...(link ? { link } : {}),
                  };
                })
            : [];
          return {
            id: group.id,
            title: group.title,
            items,
          };
        })
        .filter((group) => group.items.length > 0)
    : [];
  // These four plain-text answers keep the same order in the HTML and FAQPage.
  if (hasPaceReferences(lang)) {
    const marathon = faqGroups.find((group) => group.id === "marathon");
    const half = faqGroups.find((group) => group.id === "half-marathon");
    if (marathon?.items[2] && half?.items[2] && pageFaq[3]) {
      const [subFour] = marathon.items.splice(2, 1);
      const [subTwo] = half.items.splice(2, 1);
      const [speed] = pageFaq.splice(3, 1);
      pageFaq.unshift(subFour, subTwo, speed);
    }
  }
  const allFaqItems = [
    ...pageFaq,
    ...faqGroups.flatMap((group) =>
      group.items.map((item) => ({
        question: item.question,
        answer: item.bullets?.length
          ? `${item.answer} ${item.bullets.join(" ")}`
          : item.answer,
      })),
    ),
  ];
  const ui = tPage.raw("ui") as {
    badge: string;
    primary: string;
    docs: string;
    onThisPage: string;
    jump: Record<string, string>;
    related: string;
  };

  const howToSteps = [
    {
      name: tPage("howTo.steps.known.title"),
      text: tPage("howTo.steps.known.body"),
    },
    {
      name: tPage("howTo.steps.solve.title"),
      text: tPage("howTo.steps.solve.body"),
    },
    {
      name: tPage("howTo.steps.chart.title"),
      text: tPage("howTo.steps.chart.body"),
    },
  ];

  const pageUrl = `${siteUrl}${prefix}/running-pace-calculator`;
  const appId = schemaId(pageUrl, "app");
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
        { name: t("name"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(allFaqItems),
    }),
  ]);

  const tWalking =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "walkingCalorieCalculator.page",
        })
      : null;

  const tRunningCalorie =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "runningCalorieCalculator.page",
        })
      : null;

  const tRunningStandards =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "runningStandards.common",
        })
      : null;

  const band = paceBandLink(lang);
  const related: readonly (readonly [string, string])[] = [
    ...(band ? ([[band.href, band.label]] as const) : []),
    [`${prefix}/5k-training-plan`, tPage("related.fiveK")],
    [`${prefix}/10k-training-plan`, tPage("related.tenK")],
    [`${prefix}/half-marathon-training-plan`, tPage("related.half")],
    [`${prefix}/marathon-training-plan`, tPage("related.marathon")],
    [`${prefix}/vdot-calculator`, tPage("related.vdot")],
    [`${prefix}/race-time-predictor`, tPage("related.predictor")],
    ...(tRunningCalorie
      ? ([
          [
            "/running-calorie-calculator",
            tRunningCalorie("reciprocalLinkLabel"),
          ],
        ] as const)
      : []),
    ...(tWalking
      ? ([
          ["/walking-calorie-calculator", tWalking("reciprocalLinkLabel")],
        ] as const)
      : []),
    ...(tRunningStandards
      ? ([
          ["/running-times/1-mile", tRunningStandards("reciprocalMileLabel")],
          ["/running-times/10k", tRunningStandards("reciprocal10kLabel")],
        ] as const)
      : []),
  ];

  const method: ReactNode = (
    <div key="pace-method" className={styles.methodBlock}>
      <section id="how-to" className={styles.section}>
        <h2 className={styles.sectionTitle}>{tPage("howTo.title")}</h2>
        <ol className={styles.stepList}>
          {howToSteps.map((step, index) => (
            <li key={step.name} className={styles.stepItem}>
              <span className={styles.stepIndex}>{index + 1}</span>
              <div>
                <strong>{step.name}</strong>
                <p>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <PaceEducation lang={lang} />
    </div>
  );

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
                  href={`${prefix}/running-pace-calculator`}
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
          <RunningPaceCalculatorClient
            key={JSON.stringify(initialInputs)}
            initialInputs={initialInputs}
            lang={lang}
            method={method}
          />
        </div>
      </div>
      <div className={styles.shell}>
        <div className={styles.stack}>
          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{tPage("faqTitle")}</h2>
            <div className={styles.faqGroups}>
              <div id="faq-general" className={styles.faqGroup}>
                <h3 className={styles.faqGroupTitle}>
                  {tPage("faqGeneralTitle")}
                </h3>
                <div className={styles.faqTwoCol}>
                  {pageFaq.map((item) => (
                    <ToolFaqItem
                      key={item.question}
                      question={
                        <h4 className={styles.faqQuestionHeading}>
                          {item.question}
                        </h4>
                      }
                    >
                      {item.answer.split(/\n\n+/).map((paragraph) => (
                        <p key={paragraph}>{paragraph}</p>
                      ))}
                    </ToolFaqItem>
                  ))}
                </div>
              </div>
              {faqGroups.map((group) => (
                <div
                  key={group.id}
                  id={`faq-${group.id}`}
                  className={styles.faqGroup}
                >
                  <h3 className={styles.faqGroupTitle}>{group.title}</h3>
                  <div className={styles.faqTwoCol}>
                    {group.items.map((item) => (
                      <ToolFaqItem
                        key={item.question}
                        question={
                          <h4 className={styles.faqQuestionHeading}>
                            {item.question}
                          </h4>
                        }
                      >
                        {item.answer.split(/\n\n+/).map((paragraph) => (
                          <p key={paragraph}>{paragraph}</p>
                        ))}
                        {item.bullets ? (
                          <ul className={styles.faqBulletList}>
                            {item.bullets.map((bullet) => (
                              <li key={bullet}>{bullet}</li>
                            ))}
                          </ul>
                        ) : null}
                        {item.link ? (
                          <p className={styles.faqInlineCta}>
                            <TrackedLink
                              href={`${prefix}${item.link.href}`}
                              eventName="related_tool_clicked"
                              eventProperties={{
                                href: `${prefix}${item.link.href}`,
                                label: item.link.label,
                                location: "faq_inline_link",
                              }}
                            >
                              {item.link.label} →
                            </TrackedLink>
                          </p>
                        ) : null}
                      </ToolFaqItem>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section id="related" className={styles.section}>
            <h2 className={styles.sectionTitle}>{ui.related}</h2>
            <div className={styles.relatedGrid}>
              {related.map(([href, label]) => (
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
                  {label}
                </TrackedLink>
              ))}
            </div>
            <TrackedLink
              href={`${prefix}/tools`}
              eventName="related_tool_clicked"
              eventProperties={{
                href: `${prefix}/tools`,
                location: "tool_related_links",
              }}
              className={styles.relatedMore}
            >
              {tCommon("allToolsAction")} <span aria-hidden="true">→</span>
            </TrackedLink>
          </section>
        </div>
      </div>
      <RunningPaceAppPromo lang={lang} />
    </div>
  );
}

import { Fragment, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, ChevronDown } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TopographicPageHero } from "@/components/TopographicPageHero";
import { TrackedLink } from "@/components/TrackedLink";
import { isEnglishOnlyIndexedPath, localePrefix } from "@/lib/locale-url";
import {
  breadcrumbSchema,
  howToSchema,
  schemaGraph,
  schemaId,
  schemaLanguage,
} from "@/lib/seo-schema";
import type {
  EndurancePlanHub,
  EndurancePlanHubLabels,
} from "@/lib/endurance-plan-hubs";
import { CyclingCoachCalendarAnimation } from "./endurance-plan-hub/CyclingCoachCalendarAnimation";
import { CyclingMcpAndPhases } from "./endurance-plan-hub/CyclingMcpAndPhases";
import { EnduranceAdaptivePlanDemo } from "./endurance-plan-hub/EnduranceAdaptivePlanDemo";
import { EndurancePhaseWorkbench } from "./endurance-plan-hub/EndurancePhaseWorkbench";
import { EnduranceProductPreview } from "./endurance-plan-hub/EnduranceProductPreview";
import { getAdaptivePlanDemoCopy } from "./endurance-plan-hub/adaptive-plan-demo";
import { getCyclingAnimationCopy } from "./endurance-plan-hub/cycling-coach-animation-data";
import {
  getCyclingBenefits,
  getCyclingMcpCopy,
} from "./endurance-plan-hub/cycling-mcp-data";
import { getPhaseTimelineCopy } from "./endurance-plan-hub/phase-coach-notes";
import {
  filterAthleteMethodItems,
  getHeroBadgeLabel,
  getHubUiMicroCopy,
  getSportProfile,
  segmentCjkHeroPhrases,
} from "./endurance-plan-hub/sport-profile";
import styles from "./endurance-plan-hub/endurance-plan-hub.module.css";

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
}

function withLocalePath(prefix: string, href: string) {
  if (href.startsWith("http")) return href;
  if (href === "/") return `${prefix}/`;
  return `${prefix}${href.startsWith("/") ? href : `/${href}`}`;
}

function renderPlanHeroTitle(title: string, lang: string): ReactNode {
  const chunks = segmentCjkHeroPhrases(title, lang);
  if (!chunks) return title;
  return chunks.map((chunk, index) => {
    const leadingSpace = chunk.match(/^\s+/)?.[0] ?? "";
    const trailingSpace = chunk.match(/\s+$/)?.[0] ?? "";
    const core = chunk.trim();
    return (
      <Fragment key={`${index}-${chunk}`}>
        {index > 0 ? <wbr /> : null}
        {leadingSpace}
        {core ? <span className={styles.cjkTitleChunk}>{core}</span> : null}
        {trailingSpace}
      </Fragment>
    );
  });
}

export async function EndurancePlanHubPage({
  lang,
  page,
  labels,
}: {
  lang: string;
  page: EndurancePlanHub;
  labels: EndurancePlanHubLabels;
}) {
  const [tIntro, tScreenshot] = await Promise.all([
    getTranslations({ locale: lang, namespace: "toolIntro" }),
    getTranslations({ locale: lang, namespace: "docsScreenshot" }),
  ]);

  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const appUrl = `https://app.trainingload.ai/${lang}`;
  const routePath = page.routePath;
  const pageUrl = `${siteUrl}${prefix}${routePath}`;
  const profile = getSportProfile(page.slug);
  const ui = getHubUiMicroCopy(lang);
  const isCycling = page.slug === "cycling-training-plan";
  const demoCopy = getAdaptivePlanDemoCopy(page.slug, lang);
  const cyclingAnimationCopy = isCycling ? getCyclingAnimationCopy(lang) : null;
  const cyclingMcpCopy = isCycling ? getCyclingMcpCopy(lang) : null;
  const cyclingBenefits = isCycling ? getCyclingBenefits(lang) : null;
  const timelineCopy = getPhaseTimelineCopy(page.slug, lang);
  const heroBadge = getHeroBadgeLabel(page);
  const heroSubtitle = page.subtitle || page.promise || page.cardDescription;

  const appCreateUrl = (placement: string) => {
    const params = new URLSearchParams({
      source: page.slug,
      sport: page.appIntent,
      placement,
    });
    if (profile.appPlanDistance) {
      params.set("distance", profile.appPlanDistance);
    }
    return `${appUrl}/plans/create?${params.toString()}`;
  };
  const coachHref = `${prefix}${profile.coachHref}`;

  const visibleRelatedLinks = page.relatedLinks.filter(
    ([, href]) => lang === "en" || !isEnglishOnlyIndexedPath(href),
  );

  const jsonLd = schemaGraph([
    {
      "@type": "WebPage",
      "@id": schemaId(pageUrl, "webpage"),
      name: page.title,
      description: page.subtitle,
      url: pageUrl,
      inLanguage: schemaLanguage(lang),
      about: page.keywords.slice(0, 3).map((name) => ({
        "@type": "Thing",
        name,
      })),
    },
    page.howToSteps.length
      ? howToSchema({
          id: schemaId(pageUrl, "howto"),
          name: page.howToTitle,
          description: page.howToDescription,
          steps: page.howToSteps.map(([name, text]) => ({ name, text })),
          totalTime: page.howToTotalTime,
        })
      : null,
    {
      "@type": "FAQPage",
      "@id": schemaId(pageUrl, "faq"),
      url: `${pageUrl}#faq`,
      inLanguage: schemaLanguage(lang),
      mainEntity: page.faq.map(([question, answer]) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: {
          "@type": "Answer",
          text: answer,
        },
      })),
    },
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: labels.home, item: `${siteUrl}${prefix}/` },
        { name: labels.plans, item: `${siteUrl}${prefix}/plan` },
        { name: page.sport, item: pageUrl },
      ],
    }),
  ]);

  return (
    <div className={styles.page} data-endurance-plan-hub={page.slug}>
      <JsonLd id={`${page.slug}-structured-data`} data={jsonLd} />

      <TopographicPageHero
        badge={heroBadge}
        title={renderPlanHeroTitle(page.title, lang)}
        subtitle={heroSubtitle}
        expandLabel={tIntro("expand")}
        collapseLabel={tIntro("collapse")}
      >
        <div className={styles.heroActions}>
          <TrackedLink
            href={appCreateUrl("hero_primary")}
            eventName="plan_personalize_click"
            eventProperties={{
              slug: page.slug,
              source_page: page.slug,
              placement: "hero_primary",
              locale: lang,
            }}
            className={styles.primaryButton}
          >
            <span>{page.finalCta}</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </TrackedLink>
          <TrackedLink
            href="#live-demo"
            eventName="plan_framework_start_click"
            eventProperties={{
              slug: page.slug,
              source_page: page.slug,
              placement: "hero_secondary",
              locale: lang,
            }}
            className={styles.secondaryButton}
          >
            <span>{demoCopy.seeDemoCta}</span>
          </TrackedLink>
        </div>
        <p className={styles.heroDestinationNote}>{ui.heroDestinationNote}</p>
      </TopographicPageHero>

      {/* 1. Interactive Dynamic Coach Plan Example (immediately below Hero) */}
      <section
        id="live-demo"
        aria-label={
          cyclingAnimationCopy ? cyclingAnimationCopy.demoBadge : demoCopy.sharedGoal
        }
        className={styles.demoSection}
      >
        <div className={styles.shell}>
          {cyclingAnimationCopy ? (
            <CyclingCoachCalendarAnimation copy={cyclingAnimationCopy} />
          ) : (
            <EnduranceAdaptivePlanDemo
              slug={page.slug}
              lang={lang}
              demo={demoCopy}
              appCreateHref={appCreateUrl("adaptive_demo")}
              viewPhasesLabel={labels.viewFramework}
            />
          )}
        </div>
      </section>

      {/* 2. Live Product Preview & Adaptive Coach Method */}
      <section
        id="plan-method"
        aria-labelledby="plan-method-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className={styles.sectionHeader}>
            <h2 id="plan-method-heading" className={styles.sectionTitle}>
              {page.methodTitle}
            </h2>
            <p className={styles.sectionLead}>{page.methodSubtitle}</p>
          </div>

          <EnduranceProductPreview
            lang={lang}
            surfaces={profile.surfaceOrder}
            webLabel={tScreenshot("webPlatform")}
            mobileLabel={tScreenshot("mobilePlatform")}
            ui={ui}
          />

          {cyclingBenefits ? (
            <div
              className={styles.cyclingBenefitsGrid}
              data-cycling-benefits="true"
            >
              {cyclingBenefits.map((item) => (
                <article key={item.title} className={styles.cyclingBenefitItem}>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          ) : (
            <>
              <p className={styles.promiseQuote}>{page.promise}</p>

              <div className={styles.methodGrid}>
                {page.methodSections.map(([title, text, items]) => {
                  const athleteItems = filterAthleteMethodItems(items);
                  return (
                    <article key={title} className={styles.methodCol}>
                      <h3>{title}</h3>
                      <p>{text}</p>
                      <ul className={styles.checkList}>
                        {athleteItems.map((item) => (
                          <li key={item}>
                            <CheckCircle2
                              className={styles.checkIcon}
                              aria-hidden="true"
                            />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>

      {/* 3. Cycling: MCP Spotlight (10-client wall) + Always-Expanded Phases | Other 3 slugs: unchanged Round 5 Timeline */}
      {cyclingMcpCopy ? (
        <CyclingMcpAndPhases
          lang={lang}
          mcpCopy={cyclingMcpCopy}
          mcpHref={withLocalePath(prefix, "/features/mcp")}
          phaseTitle={page.phaseTitle}
          phaseSubtitle={page.phaseSubtitle}
          previewRows={page.previewRows}
          weeksSummary={page.weeks}
          levelSummary={page.level}
          volumeSummary={page.weeklyVolume}
          metricAnchors={profile.metricAnchors}
          timelineCopy={timelineCopy}
        />
      ) : (
        <section
          id="phases"
          aria-labelledby="phases-heading"
          className={styles.section}
        >
          <div className={styles.shell}>
            <div className={styles.sectionHeader}>
              <h2 id="phases-heading" className={styles.sectionTitle}>
                {page.phaseTitle}
              </h2>
              <p className={styles.sectionLead}>{page.phaseSubtitle}</p>
            </div>

            <EndurancePhaseWorkbench
              previewRows={page.previewRows}
              weeksSummary={page.weeks}
              levelSummary={page.level}
              volumeSummary={page.weeklyVolume}
              raceSplits={profile.raceSplits}
              metricAnchors={profile.metricAnchors}
              timelineMode={profile.timelineMode}
              ui={ui}
              timelineCopy={timelineCopy}
            />
          </div>
        </section>
      )}

      {/* 4. Who It's For */}
      <section
        id="plan-fit"
        aria-labelledby="plan-fit-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className={styles.fitLayout}>
            <div>
              <h2 id="plan-fit-heading" className={styles.sectionTitle}>
                {renderPlanHeroTitle(page.forTitle, lang)}
              </h2>
              {page.trustItems.length > 0 ? (
                <ul className={styles.trustList}>
                  {page.trustItems.map((item) => (
                    <li key={item}>
                      <CheckCircle2
                        className={styles.checkIcon}
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <ul className={styles.fitList}>
              {page.forItems.map((item) => (
                <li key={item}>
                  <CheckCircle2
                    className={styles.checkIcon}
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 4. How to Start */}
      <section
        id="how-to"
        aria-labelledby="how-to-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className={styles.sectionHeader}>
            <h2 id="how-to-heading" className={styles.sectionTitle}>
              {page.howToTitle}
            </h2>
            <p className={styles.sectionLead}>{page.howToDescription}</p>
          </div>

          <ol className={styles.stepList}>
            {page.howToSteps.map(([name, text]) => (
              <li key={name} className={styles.stepItem}>
                <h3>{name}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 5. AI Adjustment Loop */}
      <section
        id="ai-adjustments"
        aria-labelledby="ai-adjustments-heading"
        className={`${styles.section} ${styles.surfaceBand}`}
      >
        <div className={styles.shell}>
          <div className={styles.sectionHeader}>
            <h2 id="ai-adjustments-heading" className={styles.sectionTitle}>
              {page.aiTitle}
            </h2>
            <p className={styles.sectionLead}>{page.aiSubtitle}</p>
          </div>

          <div className={styles.signalGrid}>
            {page.aiSignals.map(([title, text]) => (
              <article key={title} className={styles.signalCard}>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>

          <div className={styles.aiActionWrap}>
            <TrackedLink
              href={appCreateUrl("ai_section_primary")}
              eventName="plan_personalize_click"
              eventProperties={{
                slug: page.slug,
                source_page: page.slug,
                placement: "ai_section_primary",
                locale: lang,
              }}
              className={styles.primaryButton}
            >
              <span>{labels.createInApp}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </TrackedLink>
            <TrackedLink
              href={coachHref}
              eventName="plan_related_click"
              eventProperties={{
                slug: page.slug,
                target: coachHref,
                cta_location: "ai_section",
              }}
              className={styles.secondaryButton}
            >
              <span>{page.secondaryCta}</span>
            </TrackedLink>
          </div>
        </div>
      </section>

      {/* 6. Related Tools & Plans */}
      {visibleRelatedLinks.length > 0 ? (
        <section
          id="related"
          aria-labelledby="related-heading"
          className={styles.section}
        >
          <div className={styles.shell}>
            <div className={styles.sectionHeader}>
              <h2 id="related-heading" className={styles.sectionTitle}>
                {page.relatedTitle}
              </h2>
            </div>

            <div className={styles.relatedGrid}>
              {visibleRelatedLinks.map(([title, href, text]) => (
                <TrackedLink
                  key={href}
                  href={withLocalePath(prefix, href)}
                  eventName="plan_related_click"
                  eventProperties={{
                    slug: page.slug,
                    target: href,
                    cta_location: "related",
                  }}
                  className={styles.relatedCard}
                >
                  <span className={styles.relatedCardHead}>
                    <span>{title}</span>
                    <ArrowRight
                      className={styles.relatedArrow}
                      aria-hidden="true"
                    />
                  </span>
                  <p>{text}</p>
                </TrackedLink>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* 7. FAQ */}
      <section
        id="faq"
        aria-labelledby="faq-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className={styles.faqShell}>
            <h2 id="faq-heading" className={styles.sectionTitle}>
              {page.faqTitle}
            </h2>
            <p className={styles.sectionLead}>{page.faqSubtitle}</p>

            <div className={styles.faqList}>
              {page.faq.map(([question, answer], index) => (
                <details
                  key={question}
                  className={styles.faqItem}
                  open={index === 0}
                >
                  <summary className={styles.faqSummary}>
                    <span>{question}</span>
                    <ChevronDown
                      className={styles.faqChevron}
                      aria-hidden="true"
                    />
                  </summary>
                  <p className={styles.faqAnswer}>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 8. Atmospheric Monochrome Closing CTA */}
      <section
        className={
          isCycling
            ? `${styles.closingSection} ${styles.closingSectionCompact}`
            : styles.closingSection
        }
        data-closing-cta={isCycling ? "cycling-minimal" : "default"}
      >
        <div aria-hidden="true" className={styles.closingGlow} />
        <div className={styles.shell}>
          <div className={styles.closingInner}>
            {isCycling ? null : (
              <p className={styles.closingKicker}>{heroBadge}</p>
            )}
            <h2 className={styles.closingTitle}>{page.finalTitle}</h2>
            {isCycling ? null : (
              <p className={styles.closingBody}>{page.finalText}</p>
            )}
            <div className={styles.closingActions}>
              <TrackedLink
                href={appCreateUrl("final")}
                eventName="plan_personalize_click"
                eventProperties={{
                  slug: page.slug,
                  source_page: page.slug,
                  placement: "final",
                  locale: lang,
                }}
                className={styles.primaryButton}
              >
                <span>{page.finalCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </TrackedLink>
              {isCycling ? null : (
                <TrackedLink
                  href={coachHref}
                  eventName="plan_related_click"
                  eventProperties={{
                    slug: page.slug,
                    target: coachHref,
                    cta_location: "final_secondary",
                  }}
                  className={styles.secondaryButton}
                >
                  <span>{page.secondaryCta}</span>
                </TrackedLink>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

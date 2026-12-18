import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Plus } from "lucide-react";
import { i18n } from "@/lib/i18n";
import { optimizeSeoText } from "@/lib/seo-metadata";
import { JsonLd } from "@/components/JsonLd";
import {
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  FREE_WEB_OFFER,
  itemListSchema,
  schemaGraph,
  schemaId,
  schemaLanguage,
} from "@/lib/seo-schema";
import { TrackedLink } from "@/components/TrackedLink";
import {
  HomeHeroWorksWith,
  HomePlatformShowcase,
} from "./_components/HomeIntegrationLogos";
import {
  HomeClosingProductPreview,
  HomeProductShowcase,
  type HomeProductShowcaseModule,
} from "./_components/HomeProductShowcase";
import {
  HomeHeroDemoPreview,
  type HomeHeroDemoCopy,
} from "./_components/HomeHeroDemoPreview";
import { HomeMcpShowcase } from "./_components/HomeMcpShowcase";
import {
  HOME_RUNNING_PLAN_ROUTES,
  HomeTrainingPlanSpotlight,
  type HomeTrainingPlanSpotlightCopy,
} from "./_components/HomeTrainingPlanSpotlight";
import { HomePricingPreview } from "./_components/HomePricingPreview";
import {
  HOME_OPEN_GRAPH_IMAGE_PATH,
  homeOpenGraphImage,
  homeTwitterImage,
} from "@/lib/social-metadata";
import { rssFeedAlternates } from "@/lib/rss";
import { newUserGiftValues } from "@/lib/offer-content";
import { IOS_APP_STORE_URL } from "@/lib/app-links";
import { publicDemoDestination } from "@/lib/public-demo-url";
import {
  HomeOpenSourceSection,
  type HomeOpenSourceCopy,
} from "./_components/HomeOpenSourceSection";
import styles from "./_components/home-landing.module.css";

type HomeFaq = {
  q: string;
  a: string;
};

type HeroVisibleCopy = {
  eyebrow: string;
  subtitleBefore: string;
  subtitleHighlight: string;
  subtitleAfter: string;
  planCta: string;
  startCta: string;
  demoPreview: HomeHeroDemoCopy;
  iphoneSupport: string;
  worksWith: { label: string; more: string };
};

type FeatureMatrixItemCopy = {
  title: string;
  description: string;
};

type PageModuleCopy = {
  name: string;
  title: string;
  description: string;
  points: string[];
  cta?: string;
};

const PAGE_MODULE_ORDER = [2, 1, 3, 0] as const;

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

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "home.metadata" });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw) ? keywordsRaw : undefined;
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, "/");
  const ogImageUrl = `${siteUrl}${HOME_OPEN_GRAPH_IMAGE_PATH}`;
  // X caches card images aggressively. Bump the versioned URL when the asset changes.
  const twitterImageUrl = ogImageUrl;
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
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [homeOpenGraphImage(ogImageUrl)],
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [homeTwitterImage(twitterImageUrl)],
    },
    robots: robotsForPublicPath(lang, "/"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, "/"),
      types: rssFeedAlternates(siteUrl),
    },
  };
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const [t, tPlans, tNav] = await Promise.all([
    getTranslations({ locale: lang, namespace: "home" }),
    getTranslations({ locale: lang, namespace: "runningPlanPages.collection" }),
    getTranslations({ locale: lang, namespace: "nav" }),
  ]);
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const prefix = localePrefix(lang);
  const pageUrl = absoluteLocalizedUrl(siteUrl, lang, "/");
  const appUrl = `https://app.trainingload.ai/${lang}`;
  const demoUrl = publicDemoDestination(lang).href;
  const inLanguage = schemaLanguage(lang);

  const heroTitleLines = t.raw("hero.titleLines") as string[];
  const faqs = t.raw("faq.items") as HomeFaq[];
  const visibleFaqs = faqs.slice(0, 6);

  const heroVisible = t.raw("heroVisible") as HeroVisibleCopy;
  const planSpotlight = t.raw("planSpotlight") as HomeTrainingPlanSpotlightCopy;
  const openSource = t.raw("openSource") as HomeOpenSourceCopy;
  const gift = newUserGiftValues(process.env);
  const bottomTrialNote = t("bottomTrialNote", {
    days: gift.accessDays,
  });
  const featureMatrix = t.raw("featureMatrix") as {
    eyebrow: string;
    title: string;
    subtitle: string;
    items: FeatureMatrixItemCopy[];
  };

  const pageModulesRaw = t.raw("pageModules") as {
    eyebrow: string;
    title: string;
    subtitle: string;
    modules: PageModuleCopy[];
  };
  const pageModules = {
    ...pageModulesRaw,
    modules: PAGE_MODULE_ORDER.map((sourceIndex) => ({
      ...pageModulesRaw.modules[sourceIndex],
      sourceIndex,
    })),
  };
  const productShowcaseModules: HomeProductShowcaseModule[] =
    pageModules.modules.map((module) => {
      const destinations = {
        0: {
          href: `${prefix}/ai-coach`,
          cta: module.cta ?? tNav("aiPlans"),
          eventName: "home_ai_coach_click",
        },
        1: {
          href: appUrl,
          cta: module.cta ?? t("hero.cta"),
          eventName: "home_app_click",
        },
        2: {
          href: `${prefix}/plan`,
          cta: module.cta ?? tPlans("cardPrimary"),
          eventName: "home_plan_hub_click",
        },
        3: {
          href: `${prefix}/training-load`,
          cta: module.cta ?? tNav("trainingLoad"),
          eventName: "home_training_load_click",
        },
      } as const;
      const destination =
        destinations[module.sourceIndex as keyof typeof destinations];

      return {
        ...module,
        ...destination,
      };
    });

  const organizationId = schemaId(siteUrl, "organization");
  const websiteId = schemaId(siteUrl, "website");
  const appId = schemaId(siteUrl, "app");
  const webpageId = schemaId(pageUrl, "webpage");
  const faqId = schemaId(pageUrl, "faq");

  const structuredData = schemaGraph([
    {
      "@type": "Organization",
      "@id": organizationId,
      name: "Trainingload.ai",
      url: siteUrl,
      logo: `${siteUrl}/LOGO.png`,
      sameAs: ["https://github.com/trainingload-ai/trainingloadai"],
    },
    {
      "@type": "WebSite",
      "@id": websiteId,
      name: "Trainingload.ai",
      url: `${siteUrl}/`,
      publisher: { "@id": organizationId },
      inLanguage,
    },
    {
      "@type": "WebApplication",
      "@id": appId,
      name: "Trainingload.ai",
      url: appUrl,
      description: t("hero.subtitle"),
      applicationCategory: "HealthApplication",
      operatingSystem: "Web, iOS",
      installUrl: IOS_APP_STORE_URL,
      isAccessibleForFree: true,
      offers: FREE_WEB_OFFER,
      publisher: { "@id": organizationId },
      inLanguage,
      featureList: featureMatrix.items.map((item) => item.title),
    },
    {
      "@type": "WebPage",
      "@id": webpageId,
      url: pageUrl,
      name: heroTitleLines.join(" "),
      description: t("hero.subtitle"),
      isPartOf: { "@id": websiteId },
      about: { "@id": appId },
      mainEntity: { "@id": appId },
      inLanguage,
    },
    {
      "@type": "FAQPage",
      "@id": faqId,
      url: `${pageUrl}#faq`,
      isPartOf: { "@id": webpageId },
      inLanguage,
      mainEntity: visibleFaqs.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.a,
        },
      })),
    },
    itemListSchema({
      id: schemaId(pageUrl, "free-running-plans"),
      items: HOME_RUNNING_PLAN_ROUTES.map((route, index) => ({
        name: planSpotlight.plans[index]?.title ?? route,
        description: planSpotlight.plans[index]?.meta ?? planSpotlight.subtitle,
        url: `${siteUrl}${prefix}${route}`,
      })),
    }),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd id="home-structured-data" data={structuredData} />

      {/* Hero: Feathered Contour Backdrop aligned with /features + Monochrome CTAs + Official Logo Bar + Crisp Demo Stage */}
      <header className={styles.heroHeader}>
        <div className={`${styles.bleed} ${styles.heroBanner}`}>
          <HeroContourBackdrop />
          <div className={`${styles.shell} relative z-10 pt-10 pb-2 text-center md:pt-14`}>
            <h1 className={styles.heroTitle}>
              <span className="flex flex-col items-center gap-1 md:gap-1.5">
                <span>{heroTitleLines[0]}</span>
                <span className={styles.heroTitleSecondary}>
                  {heroTitleLines[1]}
                </span>
              </span>
            </h1>

            <p className={styles.heroSubtitle}>
              {heroVisible.subtitleBefore}
              <span className="font-medium text-foreground">
                {heroVisible.subtitleHighlight}
              </span>
              {heroVisible.subtitleAfter}
            </p>

            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href={appUrl}
                data-testid="home-hero-primary-cta"
                className={`${styles.primaryButton} w-full sm:w-auto`}
              >
                <span>{heroVisible.startCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
              <TrackedLink
                href={`${prefix}/plan`}
                eventName="home_plan_hub_click"
                eventProperties={{ placement: "hero" }}
                data-testid="home-hero-plans-cta"
                className={`${styles.secondaryButton} w-full sm:w-auto`}
              >
                <span>{heroVisible.planCta}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </TrackedLink>
            </div>

            <p className="mt-4 text-xs font-medium text-muted-foreground">
              {heroVisible.iphoneSupport}
            </p>
          </div>
        </div>

        <div className={`${styles.shell} relative z-10 mt-10 md:mt-12`}>
          <HomeHeroWorksWith
            label={heroVisible.worksWith.label}
            moreLabel={heroVisible.worksWith.more}
          />
        </div>

        <div className={`${styles.shell} relative z-10 mt-10 md:mt-12`}>
          <HomeHeroDemoPreview
            key={demoUrl}
            copy={heroVisible.demoPreview}
            demoUrl={demoUrl}
            lang={lang}
          />
        </div>
      </header>

      <HomeTrainingPlanSpotlight copy={planSpotlight} prefix={prefix} />

      <HomeProductShowcase
        copy={{
          eyebrow: pageModules.eyebrow,
          title: pageModules.title,
          subtitle: pageModules.subtitle,
        }}
        lang={lang}
        modules={productShowcaseModules}
      />

      <HomeMcpShowcase lang={lang} prefix={prefix} />

      <HomeOpenSourceSection copy={openSource} lang={lang} />

      <section id="platforms" className={styles.section}>
        <div className={styles.shell}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={styles.sectionTitle}>{t("platforms.title")}</h2>
            <p className={`${styles.sectionCopy} mx-auto`}>
              {t("platforms.subtitle")}
            </p>
          </div>
          <div className="mt-10">
            <HomePlatformShowcase
              comingSoonLabel={t("platforms.comingSoonLabel")}
            />
          </div>
        </div>
      </section>

      <HomePricingPreview lang={lang} appUrl={appUrl} />

      {/* Calm Centered Narrow FAQ using native <details> */}
      <section
        id="faq"
        aria-labelledby="home-faq-heading"
        className={styles.section}
      >
        <div className={styles.shell}>
          <div className="mx-auto max-w-3xl">
            <div className="text-center">
              <h2 id="home-faq-heading" className={styles.sectionTitle}>
                {t("faq.title")}
              </h2>
              <p className={`${styles.sectionCopy} mx-auto`}>
                {t("faq.subtitle")}
              </p>
            </div>

            <div className={`${styles.faqList} mt-10 md:mt-12`}>
              {visibleFaqs.map((item) => (
                <details key={item.q}>
                  <summary>
                    <span>{item.q}</span>
                    <Plus className="size-5 shrink-0" aria-hidden="true" />
                  </summary>
                  <div className={styles.faqAnswer}>
                    <p>{item.a}</p>
                  </div>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Feathered Closing CTA Band with Real Light/Dark Product Screenshots (aligned with /features) */}
      <section
        id="closing-cta"
        data-testid="home-closing-section"
        className={`${styles.bleed} ${styles.closingSection}`}
      >
        <div aria-hidden="true" className={styles.closingAtmosphere} />
        <div className={`${styles.shell} relative z-10`}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={styles.sectionTitle}>{t("bottomCta.title")}</h2>
            <p className={`${styles.sectionCopy} mx-auto`}>
              {t("bottomCta.subtitle")}
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href={appUrl}
                className={`${styles.primaryButton} w-full sm:w-auto`}
              >
                <span>{t("bottomCta.secondaryButton")}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
              <Link
                href={`${prefix}/plan`}
                className={`${styles.secondaryButton} w-full sm:w-auto`}
              >
                <span>{t("bottomCta.button")}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
            <p className="mt-4 text-xs font-medium text-muted-foreground">
              {bottomTrialNote}
            </p>
          </div>

          <div className={styles.closingStage}>
            <HomeClosingProductPreview lang={lang} />
          </div>
        </div>
      </section>
    </div>
  );
}

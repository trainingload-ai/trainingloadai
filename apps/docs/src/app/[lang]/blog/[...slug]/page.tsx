import { paceBandLink } from "@/lib/pace-band-link";
import en from "@trainingloadai/messages/docs/en.json";
import { HrvNumbersByAge } from "@/components/HrvNumbersByAge";
import { HrvGuideLink } from "@/components/HrvGuideLink";
import { RunningFormDrillsGuide } from "@/components/RunningFormDrillsGuide";
import { runningFormDrillsGuide } from "@/lib/running-form-drills";
import { zone2Guide } from "@/lib/zone-2-guide";
import { notFound } from "next/navigation";
import {
  blogAlternatesForSlug,
  generateBlogParamsWithFallback,
  getBlogPageWithFallback,
} from "@/lib/blog-source";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { HOME_OPEN_GRAPH_IMAGE_PATH } from "@/lib/social-metadata";
import { rssFeedAlternates } from "@/lib/rss";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { JsonLd } from "@/components/JsonLd";
import { ClientMessages } from "@/components/ClientMessages";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { isSupportedLocale } from "@/lib/i18n";
import { isEnglishOnlyIndexedPath, localePrefix } from "@/lib/locale-url";
import {
  breadcrumbSchema,
  dateLocale,
  faqPageSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  schemaLanguage,
  webPageSchema,
} from "@/lib/seo-schema";
import { getMDXComponents } from "@/mdx-components";
import { ZoomableImage } from "@/components/ZoomableImage";
import { BlogArticleLink } from "@/components/BlogArticleLink";
import { SweatSodiumCalculator } from "@/components/calculators/SweatSodiumCalculator";
import { RunningElectrolytesDecisionTable } from "@/components/calculators/RunningElectrolytesDecisionTable";
import { RUNNING_ELECTROLYTES_CHART_IMAGE } from "@/lib/sweat-sodium";

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
}

function resolveAbsoluteUrl(siteUrl: string, input: string) {
  if (!input) return input;
  if (input.startsWith("http://") || input.startsWith("https://")) return input;
  if (input.startsWith("/")) return `${siteUrl}${input}`;
  return `${siteUrl}/${input}`;
}

export function generateStaticParams() {
  return generateBlogParamsWithFallback();
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string[]; lang: string }>;
}): Promise<Metadata> {
  const params = await props.params;
  if (!isSupportedLocale(params.lang)) notFound();
  const slugPath = params.slug.join("/");
  if (
    isEnglishOnlyIndexedPath(`/blog/${slugPath}`) &&
    params.lang !== "en"
  ) {
    return {};
  }
  const resolved = getBlogPageWithFallback(params.slug, params.lang);
  if (!resolved) return {};
  const { page, contentLanguage, isFallback } = resolved;

  const siteUrl = getSiteUrl();
  const canonicalPrefix = localePrefix(contentLanguage);
  const url = `${siteUrl}${canonicalPrefix}/blog/${params.slug.join("/")}`;
  const publishedTime = page.data.date
    ? new Date(page.data.date).toISOString()
    : undefined;
  const ogImageRaw =
    page.data.socialImage || page.data.image || HOME_OPEN_GRAPH_IMAGE_PATH;
  const ogImage = resolveAbsoluteUrl(siteUrl, ogImageRaw);

  const isWhoopVsGarmin = slugPath === "whoop-vs-garmin";
  const isBestFitnessMcp = slugPath === "best-fitness-mcp-servers";
  const isCorosVsGarmin = slugPath === "coros-vs-garmin";
  const isGarminConnectPlusAlternatives =
    slugPath === "garmin-connect-plus-alternatives";
  const isEditorialArticle =
    isWhoopVsGarmin ||
    isBestFitnessMcp ||
    isCorosVsGarmin ||
    isGarminConnectPlusAlternatives;
  const rawTitle = page.data.seoTitle || page.data.title;
  const brandSuffix =
    contentLanguage === "zh" ||
    contentLanguage === "zh-hant" ||
    contentLanguage === "ja"
      ? "｜Trainingload.ai"
      : " | Trainingload.ai";
  const resolvedTitle =
    page.data.seoTitle || rawTitle.includes("Trainingload.ai")
      ? rawTitle
      : `${rawTitle}${brandSuffix}`;

  return {
    title: resolvedTitle,
    description: page.data.description,
    alternates: {
      canonical: url,
      languages: blogAlternatesForSlug(siteUrl, params.slug),
      types: rssFeedAlternates(siteUrl),
    },
    openGraph: {
      title: resolvedTitle,
      description: page.data.description,
      type: "article",
      publishedTime,
      authors: page.data.author ? [page.data.author] : undefined,
      url,
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: page.data.title,
        },
      ],
      siteName: isEditorialArticle ? "TrainingLoad.ai" : "Trainingload.ai",
      locale: openGraphLocale(contentLanguage),
    },
    twitter: {
      card: "summary_large_image",
      title: resolvedTitle,
      description: page.data.description,
      images: [ogImage],
    },
    keywords:
      slugPath === "zone-2-training-guide" ||
      slugPath === "hrv-numbers-by-age" ||
      slugPath === "running-form-drills" ||
      isEditorialArticle
        ? page.data.tags
        : [
            ...(page.data.tags ?? []),
            "endurance training",
            "training analytics",
            "Trainingload.ai",
          ],
    authors: page.data.author ? [{ name: page.data.author }] : undefined,
    ...(isEditorialArticle
      ? { creator: "TrainingLoad.ai", publisher: "TrainingLoad.ai" }
      : {}),
    robots: isFallback ? { index: false, follow: true } : undefined,
  };
}

export default async function BlogPostPage(props: {
  params: Promise<{ slug: string[]; lang: string }>;
}) {
  const params = await props.params;
  const { lang } = params;
  if (!isSupportedLocale(lang)) notFound();
  const slugPath = params.slug.join("/");
  if (isEnglishOnlyIndexedPath(`/blog/${slugPath}`) && lang !== "en") {
    notFound();
  }
  const siteUrl = getSiteUrl();
  const prefix = localePrefix(lang);
  const resolved = getBlogPageWithFallback(params.slug, lang);
  const t = await getTranslations({ locale: lang, namespace: "blog.page" });

  if (!resolved) {
    notFound();
  }

  const { page, contentLanguage } = resolved;
  const canonicalPrefix = localePrefix(contentLanguage);
  const url = `${siteUrl}${canonicalPrefix}/blog/${slugPath}`;

  const isHrv = slugPath === "hrv-numbers-by-age";
  const isWhoopVsGarmin = slugPath === "whoop-vs-garmin";
  const isBestFitnessMcp = slugPath === "best-fitness-mcp-servers";
  const isCorosVsGarmin = slugPath === "coros-vs-garmin";
  const isGarminConnectPlusAlternatives =
    slugPath === "garmin-connect-plus-alternatives";
  const editorialArticleMeta = isWhoopVsGarmin
    ? { ...en.blogWhoopVsGarmin, publishedDate: "2026-12-26" }
    : isBestFitnessMcp
      ? { ...en.blogBestFitnessMcpServers, publishedDate: "2026-12-26" }
      : isCorosVsGarmin
        ? { ...en.blogCorosVsGarmin, publishedDate: "2026-12-27" }
        : isGarminConnectPlusAlternatives
          ? {
              ...en.blogGarminConnectPlusAlternatives,
              publishedDate: "2026-12-27",
            }
          : null;
  const guide = slugPath === "zone-2-training-guide" ? zone2Guide : null;
  const isRunningFormDrills = slugPath === "running-form-drills";
  const formDrills = isRunningFormDrills ? runningFormDrillsGuide : null;
  const isRunningElectrolytes = slugPath === "running-electrolytes";
  const band = isRunningElectrolytes ? paceBandLink(lang) : null;
  const isCompactToolBlog =
    isHrv ||
    slugPath === "how-many-miles-is-10000-steps" ||
    slugPath === "how-many-steps-in-a-mile" ||
    slugPath === "what-to-eat-before-running" ||
    isRunningElectrolytes ||
    isRunningFormDrills ||
    guide !== null;

  const headingSize = guide
    ? "text-2xl leading-[1.08] sm:text-4xl"
    : isCompactToolBlog
      ? "text-3xl leading-[1.08] sm:text-4xl"
      : "text-4xl leading-[1.02] sm:text-5xl md:text-6xl";
  const bylineStyle = guide
    ? "mt-3"
    : isHrv
      ? "mt-4 pt-3"
      : `${isCompactToolBlog ? "mt-4 pt-3" : "mt-8 pt-5"} border-t border-neutral-300 dark:border-neutral-700`;

  const blogFaqItems: ReadonlyArray<{ question: string; answer: string }> =
    slugPath === "how-many-steps-in-a-mile"
      ? [
          {
            question: "How many steps is a mile for a 5'2\" woman?",
            answer:
              "Using the female-average walking ratio (157.5 cm x 0.413 = 65.0 cm per step), a 5'2\" woman takes roughly 2,475 to 2,480 walking steps per mile.",
          },
          {
            question: "How many steps is 3 miles?",
            answer:
              "Three miles is roughly 6,150 to 7,200 walking steps for most adults, or about 4,350 to 5,550 running steps depending on height and pace.",
          },
          {
            question: "Why does running a mile take fewer steps than walking?",
            answer:
              "Running includes a flight phase that dramatically lengthens each step, so even at a higher cadence you cover a mile in 400 to 800 fewer steps than walking.",
          },
          {
            question: "How many steps are in a 5K and a marathon?",
            answer:
              "A 5K takes about 6,400 to 7,450 walking steps or 4,500 to 5,750 running steps. A marathon typically totals 38,000 to 48,500 running steps.",
          },
          {
            question: "How many miles should I walk a day?",
            answer:
              "Most health studies show strong benefits between 7,000 and 10,000 steps per day, equal to roughly 3 to 5 miles.",
          },
          {
            question: "How do I measure my exact stride length at home?",
            answer:
              "Walk 20 natural steps along a flat surface, measure total distance, divide by 20 for your step length, and divide 1,609.344 meters by that step length.",
          },
        ]
      : slugPath === "what-to-eat-before-running"
        ? [
            {
              question: "Can I eat peanut butter before running?",
              answer:
                "Yes, in small amounts with enough lead time. Keep it to 1 tablespoon on white toast or with a banana about 1.5 to 2 hours before running, and avoid it within 30 minutes of starting.",
            },
            {
              question: "Can I eat 20 minutes before running?",
              answer:
                "Yes, stick to 20 to 30 grams of simple, low-fiber, near-zero-fat carbs such as half a banana, an energy gel, 2 to 3 dates, an applesauce pouch, or a sports drink.",
            },
            {
              question: "Is it better to run on an empty stomach?",
              answer:
                "For an easy jog under 45 minutes, running fasted is fine for most healthy runners. For tempo runs, intervals, or runs over 60 minutes, eating carbohydrates beforehand preserves pace and recovery.",
            },
            {
              question: "Can I drink coffee before a run?",
              answer:
                "Yes. A moderate caffeine dose (1 to 3 mg/kg) 30 to 60 minutes before running can lower perceived effort and support endurance performance.",
            },
            {
              question: "How much water should I drink before a run?",
              answer:
                "Aim for 5 to 7 ml per kg of body weight (roughly 400 to 600 ml) over the 2 to 4 hours before running, with small sips 15 minutes before starting.",
            },
            {
              question: "What if I get an upset stomach when eating before a run?",
              answer:
                "Eat solid meals 2.5 to 3 hours out, choose low-FODMAP, low-fiber carbs like white rice, sourdough toast, ripe banana, or sports drink, and train your gut on easy runs.",
            },
          ]
        : isRunningElectrolytes
          ? [
              {
                question:
                  "When should you take electrolytes for running—before, during, or after?",
                answer:
                  "Take electrolytes during runs lasting longer than 60 minutes (or shorter runs in hot, humid conditions), sipping steadily every 15–20 minutes. Before a hot long run or marathon, pre-loading with 500–1,000 mg of sodium in 500 mL of water 60–90 minutes before starting helps maintain plasma volume, and taking electrolytes afterward speeds rehydration when you finish noticeably lighter.",
              },
              {
                question: "How much sodium per hour do runners need?",
                answer:
                  "Most runners perform well on 300 to 750 mg of sodium per hour during runs over 60 minutes, targeting roughly 50–70% of hourly sweat sodium loss. Heavy or salty sweaters running in warm or humid weather often need 750 to 1,200 mg per hour, while cool, easy runs under 60 minutes usually require little or no supplemental sodium.",
              },
              {
                question:
                  "Do I need electrolytes for a 30- to 45-minute run?",
                answer:
                  "In cool or mild temperatures (<22°C / 72°F), most runners do not need an electrolyte drink for a 30- to 45-minute easy run—plain water and normal meals easily cover the small loss. Consider adding 300–500 mg of sodium if it is hot and humid, you are a heavy salty sweater, or you are doing a hard interval session before another workout later that day.",
              },
              {
                question: "How do I know if I am a salty sweater?",
                answer:
                  "Common practical signs of high sweat sodium concentration (~1,500 mg/L) include chalky white salt streaks on dark clothing, hats, or watch straps after runs; sweat that noticeably stings your eyes or tastes very salty; and strong cravings for salty foods after long sessions. If you want an exact number, combine an at-home weigh-in sweat rate test with a lab or patch sweat sodium test.",
              },
              {
                question:
                  "Can you drink too much plain water while running a marathon?",
                answer:
                  "Yes. Drinking plain water faster than you sweat dilutes blood sodium concentration and can cause exercise-associated hyponatremia (EAH), a serious medical condition. Never try to gain weight during a run—drink to thirst or stay between 50% and 80% of your measured sweat rate, and include sodium whenever runs extend past 60–90 minutes.",
              },
            ]
          : [];

  const MDXContent = page.data.body;
  const date = page.data.date ? new Date(page.data.date) : null;

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    headline: page.data.title,
    description: page.data.description,
    url,
    inLanguage: schemaLanguage(contentLanguage),
    datePublished: date?.toISOString(),
    dateModified: date?.toISOString(),
    author: {
      "@type": page.data.authorType || "Person",
      name: page.data.author || "Trainingload.ai Team",
    },
    publisher: {
      "@type": "Organization",
      name: "Trainingload.ai",
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}/LOGO_LIGHT.svg`,
      },
    },
    image:
      page.data.socialImage || page.data.image
        ? resolveAbsoluteUrl(
            siteUrl,
            page.data.socialImage || page.data.image || "",
          )
        : undefined,
    keywords: page.data.tags?.join(", "),
  };

  const singleGraphStructuredData = isHrv
    ? schemaGraph([
        {
          ...structuredData,
          "@type": "Article",
          "@id": schemaId(url, "article"),
        },
        breadcrumbSchema({
          id: schemaId(url, "breadcrumb"),
          items: [
            { name: en.hrvNumbersByAge.home, item: `${siteUrl}/` },
            { name: en.hrvNumbersByAge.blog, item: `${siteUrl}/blog` },
            { name: page.data.title, item: url },
          ],
        }),
        faqPageSchema({
          id: schemaId(url, "faq"),
          mainEntity: normalizeSchemaFaqItems(en.hrvNumbersByAge.faq),
        }),
      ])
    : editorialArticleMeta
      ? schemaGraph([
          {
            "@type": "Article",
            "@id": schemaId(url, "article"),
            mainEntityOfPage: {
              "@type": "WebPage",
              "@id": url,
            },
            headline: page.data.title,
            description: page.data.description,
            url,
            inLanguage: schemaLanguage(contentLanguage),
            datePublished: editorialArticleMeta.publishedDate,
            dateModified: editorialArticleMeta.publishedDate,
            author: {
              "@type": page.data.authorType || "Organization",
              name: page.data.author || editorialArticleMeta.author,
            },
            publisher: {
              "@type": "Organization",
              name: editorialArticleMeta.publisher,
              logo: {
                "@type": "ImageObject",
                url: `${siteUrl}/LOGO_LIGHT.svg`,
              },
            },
            image:
              page.data.socialImage || page.data.image
                ? resolveAbsoluteUrl(
                    siteUrl,
                    page.data.socialImage || page.data.image || "",
                  )
                : undefined,
            keywords: page.data.tags?.join(", "),
          },
          breadcrumbSchema({
            id: schemaId(url, "breadcrumb"),
            items: [
              { name: editorialArticleMeta.home, item: `${siteUrl}/` },
              { name: editorialArticleMeta.blog, item: `${siteUrl}/blog` },
              {
                name: editorialArticleMeta.breadcrumbTitle,
                item: url,
              },
            ],
          }),
          faqPageSchema({
            id: schemaId(url, "faq"),
            mainEntity: normalizeSchemaFaqItems(editorialArticleMeta.faq),
          }),
        ])
      : isRunningElectrolytes || guide || formDrills
    ? schemaGraph([
        guide || formDrills ? null : webPageSchema({
          id: schemaId(url, "webpage"),
          url,
          name: page.data.title,
          description: page.data.description ?? "",
          lang: contentLanguage,
          mainEntityId: schemaId(url, "article"),
          primaryImageUrl: resolveAbsoluteUrl(
            siteUrl,
            RUNNING_ELECTROLYTES_CHART_IMAGE,
          ),
        }),
        {
          "@type": guide || formDrills ? "Article" : "BlogPosting",
          "@id": schemaId(url, "article"),
          mainEntityOfPage: {
            "@id": guide || formDrills ? url : schemaId(url, "webpage"),
          },
          headline: page.data.title,
          description: page.data.description,
          url,
          inLanguage: schemaLanguage(contentLanguage),
          datePublished: date?.toISOString(),
          dateModified: date?.toISOString(),
          author: {
            "@type": page.data.authorType || "Person",
            name: page.data.author || "Trainingload.ai Team",
          },
          publisher: {
            "@type": "Organization",
            name: guide?.publisher ?? formDrills?.publisher ?? "Trainingload.ai",
            logo: {
              "@type": "ImageObject",
              url: `${siteUrl}/LOGO_LIGHT.svg`,
            },
          },
          image:
            page.data.socialImage || page.data.image
              ? resolveAbsoluteUrl(
                  siteUrl,
                  page.data.socialImage || page.data.image || "",
                )
              : undefined,
          keywords: page.data.tags?.join(", "),
        },
        breadcrumbSchema({
          id: schemaId(url, "breadcrumb"),
          items: [
            { name: guide?.home ?? formDrills?.home ?? "Home", item: `${siteUrl}/` },
            { name: guide?.blog ?? formDrills?.blog ?? "Blog", item: `${siteUrl}/blog` },
            { name: page.data.title, item: url },
          ],
        }),
        faqPageSchema({
          id: schemaId(url, "faq"),
          mainEntity: normalizeSchemaFaqItems(
            guide?.faq ?? formDrills?.faq ?? blogFaqItems,
          ),
        }),
      ])
    : null;

  const mdxElement = (
    <MDXContent
      components={getMDXComponents({
        HrvGuideLink: () => <HrvGuideLink lang={lang} />,
        HrvNumbersByAge,
        ...(isRunningFormDrills ? { RunningFormDrillsGuide } : {}),
        ...(isRunningElectrolytes
          ? {
              SweatSodiumCalculator,
              RunningElectrolytesDecisionTable,
            }
          : {}),
        pre: ({ children }: { children?: ReactNode }) => (
          <ScrollableRegion
            as="pre"
            role="group"
            label={page.data.title}
            className="min-w-full !w-full max-w-full overflow-x-auto rounded-compact border border-neutral-200 bg-white *:flex *:flex-col dark:border-border dark:bg-card"
          >
            {children}
          </ScrollableRegion>
        ),
        code: ({
          className,
          ...props
        }: ComponentPropsWithoutRef<"code">) => {
          // Check if this code is inside a pre tag (code block)
          const isCodeBlock = className?.includes("language-");
          if (isCodeBlock) {
            return <code className={className} {...props} />;
          }
          // Inline code
          return (
            <code
              className="bg-white dark:bg-card px-1.5 py-0.5 rounded text-sm"
              {...props}
            />
          );
        },
        a: ({ href, ...props }: ComponentPropsWithoutRef<"a">) => {
          if (!href) return <a {...props} />;

          return (
            <BlogArticleLink
              {...props}
              href={href}
              contentLanguage={contentLanguage}
              sourceBlogSlug={slugPath}
            />
          );
        },
      })}
    />
  );

  return (
    <>
      {singleGraphStructuredData ? (
        <JsonLd id="structured-data" data={singleGraphStructuredData} />
      ) : (
        <>
          <JsonLd id="structured-data" data={structuredData} />
          {blogFaqItems.length > 0 ? (
            <JsonLd
              id="blog-faq"
              data={{
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: blogFaqItems.map((item) => ({
                  "@type": "Question",
                  name: item.question,
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: item.answer,
                  },
                })),
              }}
            />
          ) : null}
          {isCompactToolBlog ? (
            <JsonLd
              id="blog-breadcrumb"
              data={{
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                itemListElement: [
                  {
                    "@type": "ListItem",
                    position: 1,
                    name: "Home",
                    item: `${siteUrl}/`,
                  },
                  {
                    "@type": "ListItem",
                    position: 2,
                    name: "Blog",
                    item: `${siteUrl}/blog`,
                  },
                  {
                    "@type": "ListItem",
                    position: 3,
                    name: page.data.title,
                    item: url,
                  },
                ],
              }}
            />
          ) : null}
        </>
      )}
      <article
        lang={schemaLanguage(contentLanguage)}
        className={`mx-auto w-full min-w-0 max-w-5xl overflow-x-clip px-4 md:px-6 sm:px-6 lg:px-8 ${isCompactToolBlog ? "py-6 md:py-8" : "py-12 md:py-16"}`}
      >
        <Link
          href={`${prefix}/blog`}
          className={`${isCompactToolBlog ? "mb-2" : "mb-6"} inline-flex min-h-11 items-center font-mono text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground`}
        >
          <ChevronLeft className="mr-1 size-4" />
          {t("backToBlog")}
        </Link>

        <header className={isCompactToolBlog ? "mb-4" : "mb-10"}>
          {!isCompactToolBlog &&
            !editorialArticleMeta &&
            page.data.tags &&
            page.data.tags.length > 0 && (
              <p className="mb-4 text-xs font-medium tracking-normal text-muted-foreground">
                {page.data.tags.slice(0, 4).join(" / ")}
              </p>
            )}

          <h1
            className={`max-w-4xl text-balance font-black tracking-[-0.04em] text-neutral-950 dark:text-white ${headingSize}`}
          >
            {page.data.title}
          </h1>

          {!isCompactToolBlog && page.data.description && (
            <p className="mt-6 max-w-3xl text-lg leading-8 text-neutral-600 dark:text-neutral-300 sm:text-xl">
              {page.data.description}
            </p>
          )}

          <div
            className={`${bylineStyle} flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-xs uppercase tracking-[0.07em] text-muted-foreground`}
          >
            {date && (
              <time className="whitespace-nowrap" dateTime={date.toISOString()}>
                {date.toLocaleDateString(dateLocale(contentLanguage), {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </time>
            )}

            {page.data.author && (
              <>
                <span className="hidden sm:inline">•</span>
                <span className="whitespace-nowrap">
                  {t("by")} {page.data.author}
                </span>
              </>
            )}
          </div>
        </header>

        {page.data.image && (
          <ZoomableImage
            src={page.data.image}
            alt={page.data.title}
            loading="eager"
            fetchPriority="high"
            className="mb-12 aspect-[40/21] h-auto w-full rounded-control border border-neutral-200 object-cover dark:border-neutral-800"
          />
        )}

        <div
          className={isHrv ? "max-w-4xl" : `blog-prose prose prose-lg prose-neutral mx-auto max-w-4xl dark:prose-invert
        prose-code:before:content-none prose-code:after:content-none
        prose-p:leading-8 prose-li:leading-8 prose-headings:scroll-mt-40 prose-headings:tracking-[-0.025em]
        prose-h2:mt-10 prose-h2:text-3xl prose-h2:font-bold prose-h2:leading-tight
        prose-blockquote:not-italic prose-blockquote:font-normal prose-blockquote:border-l-0
        [&_pre]:my-5 [&_pre]:overflow-x-auto [&_table]:w-full [&_table]:min-w-[42rem]`}
        >
          {isHrv ? (
            <ClientMessages
              locale="en"
              namespaces={["hrvNumbersByAge.checker", "hrvNumbersByAge.age"]}
            >
              {mdxElement}
            </ClientMessages>
          ) : isRunningElectrolytes ? (
            <ClientMessages
              locale="en"
              namespaces={["docsScreenshot", "runningElectrolytesCalculator"]}
            >
              {mdxElement}
              {band && (
                <p><Link href={band.href}>{band.label}</Link></p>
              )}
            </ClientMessages>
          ) : (
            mdxElement
          )}
        </div>
      </article>
      {isCompactToolBlog && !guide && !isHrv ? (
        <ClientMessages
          locale="en"
          namespaces={["runningPaceCalculator", "calculatorProduct"]}
        >
          <CalculatorPromo
            lang="en"
            toolId="running_pace_calculator"
            namespace="runningPaceCalculator.page.promo"
            variant="recording"
          />
        </ClientMessages>
      ) : null}
    </>
  );
}

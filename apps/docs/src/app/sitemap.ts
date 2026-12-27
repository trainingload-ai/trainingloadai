import type { MetadataRoute } from "next";
import { isSeoIndexedLanguage, SEO_INDEXED_LANGUAGES } from "@/lib/i18n";
import { source } from "@/lib/source";
import {
  blogAlternatesForSlug,
  blogIndexAlternates,
  blogSource,
  generateNativeBlogParams,
  getNativeBlogLanguages,
  getNativeBlogPages,
} from "@/lib/blog-source";
import { getConverterDirectionSlugs } from "@/lib/converter-directions";
import {
  BILINGUAL_EN_JA_PATHS,
  BILINGUAL_EN_ZH_PATHS,
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForLocales,
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
  localePrefix,
  seoIndexedLanguagesForPath,
  withLocalePath,
} from "@/lib/locale-url";
import { isIndexableSitemapUrl } from "@/lib/public-html-url";
import { stat } from "node:fs/promises";
import { join } from "node:path";

// Regenerate the sitemap at least once per day without inventing a new
// lastModified timestamp for pages whose content did not change.
export const revalidate = 86_400;

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
}

const REVIEWED_DOC_LOCALES = new Set<string>(SEO_INDEXED_LANGUAGES);

function hasNativeDocsPage(lang: string, slug: string[]) {
  return source.getPage(slug, lang)?.path.startsWith(`${lang}/`) ?? false;
}

function reviewedDocsAlternates(
  siteUrl: string,
  pathname: string,
  slug: string[],
) {
  if (isEnglishOnlyIndexedPath(pathname)) {
    return {
      languages: absoluteAlternatesForPath(siteUrl, pathname),
    };
  }
  const reviewedLocales = [...REVIEWED_DOC_LOCALES].filter((locale) =>
    hasNativeDocsPage(locale, slug),
  );
  return {
    languages: absoluteAlternatesForLocales(siteUrl, pathname, reviewedLocales),
  };
}

function getChangeFreqAndPriority(pathname: string) {
  if (pathname === "/")
    return { changeFrequency: "daily" as const, priority: 1.0 };
  if (pathname === "/docs")
    return { changeFrequency: "weekly" as const, priority: 0.9 };
  if (pathname.startsWith("/docs/"))
    return { changeFrequency: "weekly" as const, priority: 0.8 };
  if (pathname === "/blog")
    return { changeFrequency: "weekly" as const, priority: 0.8 };
  if (pathname.startsWith("/blog/"))
    return { changeFrequency: "monthly" as const, priority: 0.7 };
  if (pathname === "/tools")
    return { changeFrequency: "weekly" as const, priority: 0.85 };
  if (pathname === "/free-ai-workout-review")
    return { changeFrequency: "weekly" as const, priority: 0.92 };
  if (pathname === "/training-load")
    return { changeFrequency: "weekly" as const, priority: 0.9 };
  if (pathname === "/ai-training-plan")
    return { changeFrequency: "weekly" as const, priority: 0.9 };
  if (pathname === "/ai-marathon-training-plan")
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/ai-half-marathon-training-plan")
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/ai-coach")
    return { changeFrequency: "weekly" as const, priority: 0.9 };
  if (
    pathname === "/ai-coach/running-coach" ||
    pathname === "/ai-coach/cycling-coach"
  )
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/training-analysis")
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/alternatives")
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/plan")
    return { changeFrequency: "weekly" as const, priority: 0.9 };
  if (pathname === "/rpe-scale")
    return { changeFrequency: "monthly" as const, priority: 0.88 };
  if (pathname === "/couch-to-5k-training-plan")
    return { changeFrequency: "weekly" as const, priority: 0.92 };
  if (
    pathname === "/5k-training-plan" ||
    pathname === "/5k-training-plan/intermediate"
  )
    return { changeFrequency: "weekly" as const, priority: 0.92 };
  if (pathname === "/marathon-training-plan")
    return { changeFrequency: "weekly" as const, priority: 0.93 };
  if (
    pathname === "/10k-training-plan" ||
    pathname === "/half-marathon-training-plan"
  )
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/triathlon-training-plan")
    return { changeFrequency: "weekly" as const, priority: 0.9 };
  if (
    pathname === "/cycling-training-plan" ||
    pathname === "/ironman-training-plan" ||
    pathname === "/ironman-70-3-training-plan" ||
    pathname === "/olympic-triathlon-training-plan" ||
    pathname === "/brick-workout" ||
    pathname === "/swim-training-plan"
  )
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/features/pmc-fitness-chart")
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname === "/features/power-curve")
    return { changeFrequency: "weekly" as const, priority: 0.84 };
  if (pathname === "/features/power-rankings")
    return { changeFrequency: "weekly" as const, priority: 0.84 };
  if (pathname === "/features/custom-zones")
    return { changeFrequency: "weekly" as const, priority: 0.84 };
  if (pathname === "/features/cp-ftp-lthr-estimator")
    return { changeFrequency: "weekly" as const, priority: 0.84 };
  if (pathname === "/features/effective-vo2max-trend")
    return { changeFrequency: "weekly" as const, priority: 0.84 };
  if (pathname === "/features/best-efforts")
    return { changeFrequency: "weekly" as const, priority: 0.84 };
  if (pathname === "/features/mcp")
    return { changeFrequency: "weekly" as const, priority: 0.88 };
  if (pathname.startsWith("/features/mcp/"))
    return { changeFrequency: "weekly" as const, priority: 0.86 };
  if (pathname === "/features/fitness-fatigue-form")
    return { changeFrequency: "weekly" as const, priority: 0.86 };
  if (pathname.startsWith("/tools/"))
    return { changeFrequency: "monthly" as const, priority: 0.8 };
  // calculators / landing pages
  if (
    pathname === "/ftp-calculator" ||
    pathname === "/watts-per-kg-calculator" ||
    pathname === "/critical-power-calculator" ||
    pathname === "/lactate-threshold-calculator" ||
    pathname === "/lactate-curve-calculator" ||
    pathname === "/converter" ||
    pathname === "/fit-to-gpx" ||
    pathname === "/gpx-to-fit" ||
    pathname === "/tcx-to-gpx" ||
    pathname === "/gpx-to-tcx" ||
    pathname === "/fit-to-tcx" ||
    pathname === "/tcx-to-fit" ||
    pathname === "/fit-course-converter" ||
    pathname === "/fit-file-viewer" ||
    pathname === "/fit-to-csv" ||
    pathname === "/combine-fit-files" ||
    pathname === "/combine-gpx-files" ||
    pathname === "/fit-file-repair" ||
    pathname === "/max-heart-rate-calculator" ||
    pathname === "/heart-rate-zones-calculator" ||
    pathname === "/zone-2-heart-rate-calculator" ||
    pathname === "/css-calculator" ||
    pathname === "/vo2-max-calculator" ||
    pathname === "/cooper-test-calculator" ||
    pathname === "/vdot-calculator" ||
    pathname === "/running-pace-calculator" ||
    pathname === "/altitude-pace-calculator" ||
    pathname === "/grade-adjusted-pace-calculator" ||
    pathname === "/heat-adjusted-pace-calculator" ||
    pathname === "/race-pace-conversion-chart" ||
    pathname === "/cycling-calorie-calculator" ||
    pathname === "/stationary-bike-calorie-calculator" ||
    pathname === "/rowing-calorie-calculator" ||
    pathname === "/hiking-calorie-calculator" ||
    pathname === "/track-split-calculator" ||
    pathname === "/carb-loading-calculator" ||
    pathname === "/race-weight-calculator" ||
    pathname === "/sweat-rate-calculator" ||
    pathname === "/swimming-calorie-calculator" ||
    pathname === "/steps-to-miles-calculator" ||
    pathname === "/treadmill-pace-calculator" ||
    pathname === "/treadmill-calorie-calculator" ||
    pathname === "/walking-calorie-calculator" ||
    pathname === "/running-calorie-calculator" ||
    pathname === "/pace-band-generator" ||
    pathname === "/pace-charts" ||
    pathname === "/pace-charts/5k" ||
    pathname === "/pace-charts/10k" ||
    pathname === "/pace-charts/15k" ||
    pathname === "/pace-charts/10-miles" ||
    pathname === "/pace-charts/half-marathon" ||
    pathname === "/pace-charts/half-marathon/1-30" ||
    pathname === "/pace-charts/half-marathon/1-40" ||
    pathname === "/pace-charts/half-marathon/1-45" ||
    pathname === "/pace-charts/half-marathon/2-00" ||
    pathname === "/pace-charts/marathon" ||
    pathname === "/pace-charts/marathon/2-55" ||
    pathname === "/pace-charts/marathon/3-00" ||
    pathname === "/pace-charts/marathon/3-15" ||
    pathname === "/pace-charts/marathon/3-25" ||
    pathname === "/pace-charts/marathon/3-30" ||
    pathname === "/pace-charts/marathon/3-45" ||
    pathname === "/pace-charts/marathon/4-00" ||
    pathname === "/pace-charts/marathon/4-30" ||
    pathname === "/running-times/1k" ||
    pathname === "/running-times/1-mile" ||
    pathname === "/running-times/1-5-mile" ||
    pathname === "/running-times/3k" ||
    pathname === "/running-times/2-mile" ||
    pathname === "/running-times/3-mile" ||
    pathname === "/running-times/5k" ||
    pathname === "/running-times/5-mile" ||
    pathname === "/running-times/10k" ||
    pathname === "/running-times/10-mile" ||
    pathname === "/running-times/half-marathon" ||
    pathname === "/running-times/marathon" ||
    pathname === "/age-grading-calculator" ||
    pathname === "/race-time-predictor" ||
    pathname === "/daniels-running-formula" ||
    pathname === "/power-zones-calculator" ||
    pathname === "/tss-calculator" ||
    pathname === "/training-load-calculator" ||
    pathname === "/workout-editor"
  ) {
    return { changeFrequency: "monthly" as const, priority: 0.8 };
  }
  return { changeFrequency: "monthly" as const, priority: 0.6 };
}

function isReviewedDocsSitemapEntry(lang: string, slug: string[]) {
  const pathname = slug.length > 0 ? `/docs/${slug.join("/")}` : "/docs";
  if (isEnglishOnlyIndexedPath(pathname) && lang !== "en") return false;
  if (!REVIEWED_DOC_LOCALES.has(lang)) return false;
  return hasNativeDocsPage(lang, slug);
}

const STATIC_LAST_MODIFIED: Partial<Record<string, string>> = {
  "/5k-to-10k-training-plan": "2026-10-15",
  "/couch-to-10k-training-plan": "2026-10-15",
  "/10k-training-plan/improve": "2026-10-15",
  "/10k-training-plan/target": "2026-10-15",
  "/half-marathon-training-plan/improve": "2026-10-15",
  "/half-marathon-training-plan/target": "2026-10-15",
  "/marathon-training-plan/improve": "2026-10-15",
  "/marathon-training-plan/target": "2026-10-15",
  "/": "2026-08-28",
  "/rpe-scale": "2026-08-28",
  "/daniels-running-formula": "2026-08-25",
  "/plan": "2026-08-25",
  "/couch-to-5k-training-plan": "2026-10-15",
  "/5k-training-plan": "2026-10-15",
  "/5k-training-plan/intermediate": "2026-10-15",
  "/10k-training-plan": "2026-10-15",
  "/half-marathon-training-plan": "2026-10-15",
  "/marathon-training-plan": "2026-10-15",
  "/cycling-training-plan": "2026-09-18",
  "/ironman-70-3-training-plan": "2026-09-18",
  "/ai-training-plan": "2026-09-06",
  "/ai-marathon-training-plan": "2026-09-06",
  "/ai-half-marathon-training-plan": "2026-09-06",
  "/tss-calculator": "2026-09-18",
  "/training-load-calculator": "2026-09-18",
  "/zone-2-heart-rate-calculator": "2026-09-28",
  "/brick-workout": "2026-09-18",
  "/olympic-triathlon-training-plan": "2026-09-18",
  "/swim-training-plan": "2026-09-18",
  "/css-calculator": "2026-09-18",
  "/race-time-predictor": "2026-10-26",
  "/steps-to-miles-calculator": "2026-12-04",
  "/walking-calorie-calculator": "2026-12-09",
  "/running-pace-calculator": "2026-12-04",
  "/altitude-pace-calculator": "2026-12-10",
  "/grade-adjusted-pace-calculator": "2026-12-15",
  "/heat-adjusted-pace-calculator": "2026-12-10",
  "/race-pace-conversion-chart": "2026-12-20",
  "/cycling-calorie-calculator": "2026-12-09",
  "/stationary-bike-calorie-calculator": "2026-12-15",
  "/rowing-calorie-calculator": "2026-12-19",
  "/hiking-calorie-calculator": "2026-12-20",
  "/track-split-calculator": "2026-12-19",
  "/carb-loading-calculator": "2026-12-25",
  "/race-weight-calculator": "2026-12-25",
  "/sweat-rate-calculator": "2026-12-25",
  "/swimming-calorie-calculator": "2026-12-15",
  "/treadmill-pace-calculator": "2026-12-04",
  "/treadmill-calorie-calculator": "2026-12-09",
  "/running-calorie-calculator": "2026-12-10",
  "/pace-band-generator": "2026-12-15",
  "/pace-charts": "2026-12-04",
  "/pace-charts/5k": "2026-12-04",
  "/pace-charts/10k": "2026-12-04",
  "/pace-charts/15k": "2026-12-05",
  "/pace-charts/half-marathon": "2026-12-04",
  "/pace-charts/half-marathon/1-30": "2026-12-23",
  "/pace-charts/half-marathon/1-40": "2026-12-23",
  "/pace-charts/half-marathon/1-45": "2026-12-12",
  "/pace-charts/half-marathon/2-00": "2026-12-09",
  "/pace-charts/marathon": "2026-12-04",
  "/pace-charts/marathon/2-55": "2026-12-15",
  "/pace-charts/marathon/3-15": "2026-12-23",
  "/pace-charts/marathon/3-25": "2026-12-19",
  "/pace-charts/marathon/3-45": "2026-12-12",
  "/pace-charts/marathon/4-30": "2026-12-23",
  "/fit-to-csv": "2026-12-09",
  "/combine-fit-files": "2026-12-09",
  "/combine-gpx-files": "2026-12-12",
  "/fit-file-repair": "2026-12-12",
  "/running-times/1k": "2026-12-23",
  "/running-times/1-mile": "2026-12-09",
  "/running-times/1-5-mile": "2026-12-23",
  "/running-times/3k": "2026-12-15",
  "/running-times/2-mile": "2026-12-23",
  "/running-times/3-mile": "2026-12-15",
  "/running-times/5k": "2026-12-09",
  "/running-times/5-mile": "2026-12-23",
  "/running-times/10k": "2026-12-09",
  "/running-times/10-mile": "2026-12-23",
  "/running-times/half-marathon": "2026-12-10",
  "/running-times/marathon": "2026-12-10",
  "/docs/guide/garmin-connect-alternative-for-training-load": "2026-12-12",
  "/docs/guide/strava-alternative-for-training-load": "2026-12-10",
  "/docs/guide/chatgpt-and-claude-alternative-for-training-load": "2026-12-12",
  "/trust": "2026-12-26",
  "/age-grading-calculator": "2026-12-10",
  "/cooper-test-calculator": "2026-12-15",
  "/watts-per-kg-calculator": "2026-12-10",
  "/ironman-training-plan": "2026-12-12",
  "/triathlon-training-plan": "2026-12-12",
  "/blog/hrv-numbers-by-age": "2026-12-15",
  "/blog/running-electrolytes": "2026-12-12",
  "/blog/running-form-drills": "2026-12-20",
  "/blog/zone-2-training-guide": "2026-12-15",
  "/blog/whoop-vs-garmin": "2026-12-26",
  "/blog/best-fitness-mcp-servers": "2026-12-26",
  "/docs/mcp/prompts": "2026-12-27",
  "/blog/coros-vs-garmin": "2026-12-27",
  "/blog/garmin-connect-plus-alternatives": "2026-12-27",
  "/features/mcp/claude-code": "2026-12-20",
  "/features/mcp/codex": "2026-12-20",
  "/features/mcp/gemini": "2026-12-20",
  "/features/mcp/claude": "2026-12-21",
  "/features/mcp/chatgpt": "2026-12-21",
  "/features/mcp/grok": "2026-12-21",
  "/features/mcp/cursor": "2026-12-21",
  "/features/mcp/garmin": "2026-12-21",
  "/features/mcp/coros": "2026-12-23",
  "/features/mcp/apple-health": "2026-12-21",
  "/features/mcp/intervals-icu": "2026-12-21",
  "/features/mcp/strava": "2026-12-21",
  "/features/mcp/wahoo": "2026-12-23",
  "/features/mcp/deepseek": "2026-12-23",
};

async function safeStatMtimeMs(filePath: string) {
  try {
    const s = await stat(filePath);
    return s.mtimeMs;
  } catch {
    return null;
  }
}

function docFileCandidates(lang: string, slug: string[]) {
  const base = join(process.cwd(), "content", "docs", lang);
  if (slug.length === 0) {
    return [join(base, "index.mdx")];
  }
  const rel = join(...slug);
  return [join(base, `${rel}.mdx`), join(base, rel, "index.mdx")];
}

function blogFileCandidates(lang: string, slug: string[]) {
  const base = join(process.cwd(), "content", "blog", lang);
  const rel = slug.length ? join(...slug) : "";
  return [join(base, `${rel}.mdx`), join(base, rel, "index.mdx")];
}

async function resolveLastModifiedFromFiles(
  candidates: string[],
  fallback: Date,
) {
  let best: number | null = null;
  for (const fp of candidates) {
    const m = await safeStatMtimeMs(fp);
    if (m != null && (best == null || m > best)) best = m;
  }
  return best != null ? new Date(best) : fallback;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const entries: MetadataRoute.Sitemap = [];

  const now = new Date();
  const staticPaths = [
    "/features",
    "/training-load",
    "/ai-training-plan",
    "/ai-marathon-training-plan",
    "/ai-half-marathon-training-plan",
    "/ai-coach",
    "/ai-coach/running-coach",
    "/ai-coach/cycling-coach",
    "/training-analysis",
    "/alternatives",
    "/plan",
    "/rpe-scale",
    "/couch-to-5k-training-plan",
    "/5k-training-plan",
    "/5k-training-plan/intermediate",
    "/5k-to-10k-training-plan",
    "/couch-to-10k-training-plan",
    "/10k-training-plan",
    "/10k-training-plan/improve",
    "/10k-training-plan/target",
    "/half-marathon-training-plan",
    "/half-marathon-training-plan/improve",
    "/half-marathon-training-plan/target",
    "/marathon-training-plan",
    "/marathon-training-plan/improve",
    "/marathon-training-plan/target",
    "/cycling-training-plan",
    "/ironman-70-3-training-plan",
    "/olympic-triathlon-training-plan",
    "/swim-training-plan",
    "/features/pmc-fitness-chart",
    "/features/power-curve",
    "/features/power-rankings",
    "/features/custom-zones",
    "/features/cp-ftp-lthr-estimator",
    "/features/effective-vo2max-trend",
    "/features/best-efforts",
    "/features/mcp",
    "/features/fitness-fatigue-form",
    "/pricing",
    "/download",
    "/releases",
    "/contact",
    "/privacy",
    "/terms-and-conditions",
    "/",
    "/tools",
    "/free-ai-workout-review",
    "/workout-editor",
    "/fit-file-viewer",
    "/converter",
    "/fit-course-converter",
    "/ftp-calculator",
    "/critical-power-calculator",
    "/lactate-threshold-calculator",
    "/lactate-curve-calculator",
    "/max-heart-rate-calculator",
    "/heart-rate-zones-calculator",
    "/zone-2-heart-rate-calculator",
    "/css-calculator",
    "/vo2-max-calculator",
    "/vdot-calculator",
    "/daniels-running-formula",
    "/running-pace-calculator",
    "/race-time-predictor",
    "/power-zones-calculator",
    "/tss-calculator",
    "/training-load-calculator",
    "/brick-workout",
    ...getConverterDirectionSlugs().map((slug) => `/${slug}`),
    ...BILINGUAL_EN_JA_PATHS,
    ...BILINGUAL_EN_ZH_PATHS,
    ...ENGLISH_ONLY_INDEXED_PATHS,
  ];

  for (const pathname of staticPaths) {
    const lastModified = STATIC_LAST_MODIFIED[pathname]
      ? new Date(`${STATIC_LAST_MODIFIED[pathname]}T00:00:00.000Z`)
      : undefined;
    const languages = absoluteAlternatesForPath(siteUrl, pathname);
    for (const lang of seoIndexedLanguagesForPath(pathname)) {
      entries.push({
        url: `${siteUrl}${withLocalePath(lang, pathname)}`,
        ...(lastModified ? { lastModified } : {}),
        alternates: { languages },
        ...getChangeFreqAndPriority(pathname),
      });
    }
  }

  for (const lang of getNativeBlogLanguages()) {
    const posts = getNativeBlogPages(lang);
    const latestPublishedAt = posts.reduce<Date | null>((latest, post) => {
      const publishedAt = post.data.date ? new Date(post.data.date) : null;
      if (!publishedAt || Number.isNaN(publishedAt.getTime())) return latest;
      return !latest || publishedAt > latest ? publishedAt : latest;
    }, null);
    const urlPath = withLocalePath(lang, "/blog");

    entries.push({
      url: `${siteUrl}${urlPath}`,
      lastModified: latestPublishedAt ?? now,
      alternates: {
        languages: blogIndexAlternates(siteUrl),
      },
      ...getChangeFreqAndPriority("/blog"),
    });
  }

  for (const p of generateNativeBlogParams()) {
    const slug = Array.isArray(p.slug) ? p.slug : [];
    if (!isSeoIndexedLanguage(p.lang)) continue;
    const prefix = localePrefix(p.lang);
    const pathname = `/blog/${slug.join("/")}`;
    const page = blogSource.getPage(slug, p.lang);
    const fmDate = page?.data?.date ? new Date(page.data.date) : null;
    const lastModified =
      fmDate && !Number.isNaN(fmDate.getTime())
        ? fmDate
        : await resolveLastModifiedFromFiles(
            blogFileCandidates(p.lang, slug),
            now,
          );
    const urlPath = `${prefix}/blog/${slug.join("/")}`;
    entries.push({
      url: `${siteUrl}${urlPath}`,
      lastModified,
      alternates: {
        languages: blogAlternatesForSlug(siteUrl, slug),
      },
      ...getChangeFreqAndPriority(pathname),
    });
  }

  for (const p of source.generateParams()) {
    const slug = Array.isArray(p.slug) ? p.slug : [];
    if (!isReviewedDocsSitemapEntry(p.lang, slug)) continue;

    const tail = slug.length > 0 ? `/${slug.join("/")}` : "";
    const prefix = localePrefix(p.lang);
    const pathname = tail ? `/docs${tail}` : "/docs";
    const lastModified = await resolveLastModifiedFromFiles(
      docFileCandidates(p.lang, slug),
      now,
    );
    const urlPath = `${prefix}/docs${tail}`;
    entries.push({
      url: `${siteUrl}${urlPath}`,
      lastModified,
      alternates: reviewedDocsAlternates(siteUrl, pathname, slug),
      ...getChangeFreqAndPriority(pathname),
    });
  }

  const deduped = new Map<string, MetadataRoute.Sitemap[number]>();
  for (const item of entries) {
    if (!isIndexableSitemapUrl(item.url)) continue;
    deduped.set(item.url, item);
  }
  return [...deduped.values()];
}

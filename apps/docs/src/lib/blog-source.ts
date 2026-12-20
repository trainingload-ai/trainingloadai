import en from "@trainingloadai/messages/docs/en.json";
import { zone2Guide } from "@/lib/zone-2-guide";
import { runningFormDrillsGuide } from "@/lib/running-form-drills";
import { loader } from "fumadocs-core/source";
import { blog } from "@/.source";
import { i18n, SEO_INDEXED_LANGUAGES } from "@/lib/i18n";
import {
  absoluteAlternatesForLocales,
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
} from "@/lib/locale-url";

function isEnglishOnlyBlogSlug(slug: string[]) {
  return isEnglishOnlyIndexedPath(`/blog/${slug.join("/")}`);
}

export const blogSource = loader({
  i18n,
  baseUrl: "/blog",
  source: blog.toFumadocsSource?.() ?? blog,
});

// Resolve message-backed frontmatter for both the article and the blog index.
function resolveBlogCopy(page: ReturnType<typeof blogSource.getPages>[number]) {
  if (page.data.title === "zone2TrainingGuide.post.title") {
    return { ...page, data: { ...page.data, ...zone2Guide.post } };
  }
  if (page.data.title === "blogRunningFormDrills.post.title") {
    return { ...page, data: { ...page.data, ...runningFormDrillsGuide.post } };
  }
  if (page.data.title !== "hrvNumbersByAge") return page;
  const { title, metadata, author } = en.hrvNumbersByAge;
  return {
    ...page,
    data: {
      ...page.data,
      title,
      author,
      description: metadata.description,
      seoTitle: metadata.title,
      tags: metadata.keywords,
    },
  };
}

export function getNativeBlogPage(slug: string[], lang: string) {
  const page = blogSource.getPage(slug, lang);
  return page?.path.startsWith(`${lang}/`) ? resolveBlogCopy(page) : undefined;
}

export function getBlogPageWithFallback(slug: string[], lang: string) {
  if (isEnglishOnlyBlogSlug(slug) && lang !== i18n.defaultLanguage) {
    return undefined;
  }

  const nativePage = getNativeBlogPage(slug, lang);
  if (nativePage) {
    return {
      page: nativePage,
      contentLanguage: lang,
      isFallback: false,
    };
  }

  const fallbackPage = getNativeBlogPage(slug, i18n.defaultLanguage);
  if (!fallbackPage) return undefined;

  return {
    page: fallbackPage,
    contentLanguage: i18n.defaultLanguage,
    isFallback: lang !== i18n.defaultLanguage,
  };
}

export function getNativeBlogPages(lang: string) {
  return [...blogSource.getPages(lang)]
    .filter((page) => page.path.startsWith(`${lang}/`))
    .map(resolveBlogCopy);
}

export function getNativeBlogLanguages() {
  return SEO_INDEXED_LANGUAGES.filter(
    (lang) => getNativeBlogPages(lang).length > 0,
  );
}

export function getBlogPagesWithFallback(lang: string) {
  const nativePages = getNativeBlogPages(lang);
  if (lang === i18n.defaultLanguage) return nativePages;

  const nativeBySlug = new Map(
    nativePages.map((page) => [page.slugs.join("/"), page]),
  );
  const fallbackPages = getNativeBlogPages(i18n.defaultLanguage).filter(
    (page) => !isEnglishOnlyBlogSlug(page.slugs),
  );
  const filteredNativePages = nativePages.filter(
    (page) => !isEnglishOnlyBlogSlug(page.slugs),
  );
  const fallbackSlugs = new Set(
    fallbackPages.map((page) => page.slugs.join("/")),
  );

  return [
    ...fallbackPages.map(
      (page) => nativeBySlug.get(page.slugs.join("/")) ?? page,
    ),
    ...filteredNativePages.filter(
      (page) => !fallbackSlugs.has(page.slugs.join("/")),
    ),
  ];
}

export function blogIndexAlternates(siteUrl: string) {
  return absoluteAlternatesForLocales(
    siteUrl,
    "/blog",
    getNativeBlogLanguages(),
  );
}

export function blogPageContentLanguage(
  page: ReturnType<typeof blogSource.getPages>[number],
  requestedLanguage: string,
) {
  return page.path.startsWith(`${requestedLanguage}/`)
    ? requestedLanguage
    : i18n.defaultLanguage;
}

export function generateNativeBlogParams() {
  return blogSource
    .generateParams()
    .filter((params) => getNativeBlogPage(params.slug, params.lang));
}

export function generateBlogParamsWithFallback() {
  const uniqueSlugs = new Map<string, string[]>();

  for (const params of blogSource.generateParams()) {
    const slug = Array.isArray(params.slug) ? params.slug : [];
    uniqueSlugs.set(slug.join("/"), slug);
  }

  return i18n.languages.flatMap((lang) =>
    [...uniqueSlugs.values()]
      .filter((slug) => getBlogPageWithFallback(slug, lang))
      .map((slug) => ({ lang, slug })),
  );
}

/** Build hreflang entries only for native translations of a blog post. */
export function blogAlternatesForSlug(siteUrl: string, slug: string[]) {
  const articlePath = `/blog/${slug.join("/")}`;
  if (isEnglishOnlyBlogSlug(slug)) {
    return absoluteAlternatesForPath(siteUrl, articlePath);
  }

  const translatedLanguages = SEO_INDEXED_LANGUAGES.filter((lang) =>
    getNativeBlogPage(slug, lang),
  );
  const defaultLanguage =
    translatedLanguages.find((lang) => lang === i18n.defaultLanguage) ??
    translatedLanguages[0];

  return absoluteAlternatesForLocales(
    siteUrl,
    articlePath,
    translatedLanguages,
    defaultLanguage ?? null,
  );
}

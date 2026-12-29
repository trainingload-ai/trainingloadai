import fs from "node:fs/promises";
import path from "node:path";
import { i18n, isSupportedLocale, type DocsLocale } from "@/lib/i18n";
import { renderLLMTextFromMarkdown } from "@/lib/llm-text";
import { localePrefix } from "@/lib/locale-url";
import { parseMdxFrontmatter } from "@/lib/mdx-frontmatter.mjs";

const SAFE_SEGMENT = /^[a-z0-9-]+$/i;

export type LoadedDocsMarkdown = {
  contentLanguage: DocsLocale;
  pageUrl: string;
  markdown: string;
};

export function isSafeDocsSlugSegment(segment: string): boolean {
  return (
    typeof segment === "string" &&
    segment.length > 0 &&
    SAFE_SEGMENT.test(segment)
  );
}

function isWithinDirectory(rootDir: string, candidatePath: string): boolean {
  const relative = path.relative(rootDir, candidatePath);
  return (
    relative.length > 0 &&
    !relative.startsWith("..") &&
    !path.isAbsolute(relative)
  );
}

async function resolveDocsContentRoot(explicitRoot?: string): Promise<string> {
  if (explicitRoot) return path.resolve(explicitRoot);
  const direct = path.resolve(process.cwd(), "content", "docs");
  try {
    const stat = await fs.stat(direct);
    if (stat.isDirectory()) return direct;
  } catch {
    // Fall back to monorepo-relative path when invoked from repository root.
  }
  return path.resolve(process.cwd(), "apps", "docs", "content", "docs");
}

async function readLocaleMdxFromDisk(
  contentRoot: string,
  locale: DocsLocale,
  slug: string[],
): Promise<string | null> {
  const localeRoot = path.resolve(contentRoot, locale);
  if (!isWithinDirectory(contentRoot, localeRoot)) {
    return null;
  }

  const candidates =
    slug.length === 0
      ? [path.resolve(localeRoot, "index.mdx")]
      : [
          `${path.resolve(localeRoot, ...slug)}.mdx`,
          path.resolve(localeRoot, ...slug, "index.mdx"),
        ];

  for (const candidate of candidates) {
    if (!isWithinDirectory(localeRoot, candidate)) {
      return null;
    }
    try {
      return await fs.readFile(candidate, "utf8");
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error.code === "ENOENT" ||
          error.code === "ENOTDIR" ||
          error.code === "EISDIR")
      ) {
        continue;
      }
      throw error;
    }
  }
  return null;
}

function buildDocsPageUrl(locale: DocsLocale, slug: string[]): string {
  const prefix = localePrefix(locale);
  return slug.length > 0
    ? `${prefix}/docs/${slug.join("/")}`
    : `${prefix}/docs`;
}

export async function loadDocsMarkdownFromDisk(options: {
  lang: string;
  slug?: string[];
  siteUrl: string;
  contentRoot?: string;
}): Promise<LoadedDocsMarkdown | null> {
  const { lang, slug = [], siteUrl } = options;
  if (
    !isSupportedLocale(lang) ||
    slug.some((segment) => !isSafeDocsSlugSegment(segment))
  ) {
    return null;
  }

  const contentRoot = await resolveDocsContentRoot(options.contentRoot);
  let contentLanguage: DocsLocale = lang;
  let raw = await readLocaleMdxFromDisk(contentRoot, contentLanguage, slug);

  if (raw === null && lang !== i18n.defaultLanguage) {
    contentLanguage = i18n.defaultLanguage;
    raw = await readLocaleMdxFromDisk(contentRoot, contentLanguage, slug);
  }
  if (raw === null) return null;

  const { title, description, body } = parseMdxFrontmatter(raw);
  const pageUrl = buildDocsPageUrl(contentLanguage, slug);
  const fallbackTitle = slug.at(-1) ?? "Documentation";
  const markdown = await renderLLMTextFromMarkdown(
    {
      url: pageUrl,
      title: title || fallbackTitle,
      description,
      markdown: body,
    },
    siteUrl,
  );

  return {
    contentLanguage,
    pageUrl,
    markdown,
  };
}

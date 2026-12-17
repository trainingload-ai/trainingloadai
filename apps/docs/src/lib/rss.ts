import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import en from "@trainingloadai/messages/docs/en.json";
import { HOME_OPEN_GRAPH_IMAGE_PATH } from "@/lib/social-metadata";

export const DEFAULT_RSS_SITE_URL = "https://www.trainingload.ai";
export const RSS_FEED_PATH = "/rss.xml";
export const RSS_FEED_TITLE = "Trainingload.ai Blog";
export const RSS_FEED_DESCRIPTION =
  en.blog?.metadata?.description ||
  "Latest updates and insights from Trainingload.ai";
export const RSS_CHANNEL_IMAGE_PATH = "/LOGO.png";
export const RSS_DEFAULT_AUTHOR = "Trainingload.ai Team";
export const RSS_FEED_CONTENT_TYPE = "application/rss+xml; charset=utf-8";
export const RSS_FEED_CACHE_CONTROL =
  "public, s-maxage=3600, stale-while-revalidate=86400";

const FALLBACK_RSS_DATE = new Date("2026-01-01T00:00:00.000Z");
const INVALID_XML_CONTROL_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export interface RssBlogPageData {
  title?: string | null;
  description?: string | null;
  author?: string | null;
  date?: Date | string | number | null;
  tags?: readonly string[] | null;
  socialImage?: string | null;
  image?: string | null;
  draft?: boolean | null;
}

export interface RssBlogPageInput {
  path?: string;
  slugs: readonly string[];
  data: RssBlogPageData;
}

export interface BuildBlogRssOptions {
  siteUrl?: string;
  title?: string;
  description?: string;
  publicDir?: string;
  fallbackDate?: Date;
}

export function normalizeSiteUrl(rawSiteUrl?: string | null): string {
  const trimmed = rawSiteUrl?.trim();
  const base = trimmed || DEFAULT_RSS_SITE_URL;
  return base.replace(/\/+$/, "");
}

export function getRssSiteUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  return normalizeSiteUrl(env.NEXT_PUBLIC_BASE_URL);
}

export function rssFeedAlternates(siteUrl: string) {
  const normalizedSiteUrl = normalizeSiteUrl(siteUrl);
  return {
    "application/rss+xml": [
      {
        title: RSS_FEED_TITLE,
        url: `${normalizedSiteUrl}${RSS_FEED_PATH}`,
      },
    ],
  };
}

export function escapeXml(value: string): string {
  return value
    .replace(INVALID_XML_CONTROL_CHARS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function parseBlogDate(
  value: Date | string | number | null | undefined,
): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T00:00:00.000Z`
      : trimmed;
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export function formatRssDate(
  value: Date | string | number | null | undefined,
  fallback: Date = FALLBACK_RSS_DATE,
): string {
  const resolved = parseBlogDate(value) ?? fallback;
  return resolved.toUTCString();
}

export function inferImageMimeType(urlOrPath: string): string | undefined {
  let pathname = urlOrPath;
  try {
    pathname = new URL(urlOrPath, DEFAULT_RSS_SITE_URL).pathname;
  } catch {
    pathname = urlOrPath.split(/[?#]/, 1)[0] ?? urlOrPath;
  }

  const ext = path.extname(pathname).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".avif":
      return "image/avif";
    default:
      return undefined;
  }
}

export function resolveAbsoluteAssetUrl(
  siteUrl: string,
  rawPath: string,
): string {
  const normalizedSiteUrl = normalizeSiteUrl(siteUrl);
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return `${normalizedSiteUrl}${HOME_OPEN_GRAPH_IMAGE_PATH}`;
  }
  if (trimmed.startsWith("https://")) {
    return trimmed;
  }
  if (trimmed.startsWith("http://")) {
    return trimmed.replace(/^http:\/\//i, "https://");
  }
  if (trimmed.startsWith("//")) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith("/")) {
    return `${normalizedSiteUrl}${trimmed}`;
  }
  return `${normalizedSiteUrl}/${trimmed}`;
}

function resolvePublicDirectory(explicitDir?: string): string | undefined {
  const candidates: string[] = [];
  if (explicitDir) {
    candidates.push(explicitDir);
  }
  candidates.push(path.join(process.cwd(), "public"));
  candidates.push(path.join(process.cwd(), "apps", "docs", "public"));

  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(moduleDir, "../../public"));
  } catch {
    // Ignore when bundled into a runtime without a file URL.
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        return path.resolve(candidate);
      }
    } catch {
      // Try next candidate.
    }
  }
  return undefined;
}

function extractLocalPublicPathname(
  rawPath: string,
  siteUrl: string,
): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed.split(/[?#]/, 1)[0] ?? null;
  }

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("//")
  ) {
    try {
      const normalizedUrl = trimmed.startsWith("//")
        ? `https:${trimmed}`
        : trimmed;
      const assetUrl = new URL(normalizedUrl);
      const canonicalSiteUrl = new URL(normalizeSiteUrl(siteUrl));
      if (assetUrl.hostname !== canonicalSiteUrl.hostname) {
        return null;
      }
      return assetUrl.pathname;
    } catch {
      return null;
    }
  }

  return `/${trimmed.split(/[?#]/, 1)[0] ?? trimmed}`;
}

export function resolveLocalPublicFileSize(
  rawPath: string,
  siteUrl: string,
  publicDir?: string,
): number | undefined {
  const resolvedPublicDir = resolvePublicDirectory(publicDir);
  if (!resolvedPublicDir) return undefined;

  const localPathname = extractLocalPublicPathname(rawPath, siteUrl);
  if (!localPathname) return undefined;

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(localPathname);
  } catch {
    return undefined;
  }

  const relativePath = decodedPathname.replace(/^\/+/, "");
  if (!relativePath) return undefined;

  const candidatePath = path.resolve(resolvedPublicDir, relativePath);
  const publicDirPrefix = resolvedPublicDir.endsWith(path.sep)
    ? resolvedPublicDir
    : `${resolvedPublicDir}${path.sep}`;
  if (!candidatePath.startsWith(publicDirPrefix)) {
    return undefined;
  }

  try {
    const stat = fs.statSync(candidatePath);
    if (stat.isFile() && stat.size > 0) {
      return stat.size;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function deduplicateTags(tags: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(tags) || tags.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }

  return result;
}

function compareSlugs(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function buildBlogRssFeed(
  pages: readonly RssBlogPageInput[],
  options: BuildBlogRssOptions = {},
): string {
  const siteUrl = normalizeSiteUrl(options.siteUrl ?? getRssSiteUrl());
  const channelTitle = options.title?.trim() || RSS_FEED_TITLE;
  const channelDescription =
    options.description?.trim() || RSS_FEED_DESCRIPTION;
  const fallbackDate = options.fallbackDate ?? FALLBACK_RSS_DATE;
  const publicDir = resolvePublicDirectory(options.publicDir);

  const normalizedItems = pages
    .filter((page) => {
      if (page.data.draft) return false;
      // Enforce English-only inclusion even if mixed-locale pages are passed in.
      if (typeof page.path === "string" && !page.path.startsWith("en/")) {
        return false;
      }
      return page.slugs.length > 0;
    })
    .map((page) => {
      const slug = page.slugs
        .map((segment) => segment.trim())
        .filter(Boolean)
        .join("/");
      const publishedAt = parseBlogDate(page.data.date);
      return {
        slug,
        publishedAt,
        publishedAtMs: publishedAt?.getTime() ?? Number.NEGATIVE_INFINITY,
        data: page.data,
      };
    })
    .filter((item) => item.slug.length > 0)
    .sort((a, b) => {
      if (b.publishedAtMs !== a.publishedAtMs) {
        return b.publishedAtMs - a.publishedAtMs;
      }
      return compareSlugs(a.slug, b.slug);
    });

  const latestPublishedAt = normalizedItems.find(
    (item) => item.publishedAt !== null,
  )?.publishedAt;
  const lastBuildDate = formatRssDate(latestPublishedAt, fallbackDate);

  const blogUrl = `${siteUrl}/blog`;
  const selfUrl = `${siteUrl}${RSS_FEED_PATH}`;
  const channelImageUrl = resolveAbsoluteAssetUrl(
    siteUrl,
    RSS_CHANNEL_IMAGE_PATH,
  );

  const itemXmlBlocks = normalizedItems.map((item) => {
    const articleUrl = `${siteUrl}/blog/${item.slug}`;
    const title = item.data.title?.trim() || item.slug;
    const description = item.data.description?.trim() || title;
    const creator = item.data.author?.trim() || RSS_DEFAULT_AUTHOR;
    const pubDate = formatRssDate(item.publishedAt, fallbackDate);
    const categories = deduplicateTags(item.data.tags);

    const rawCover =
      item.data.socialImage?.trim() ||
      item.data.image?.trim() ||
      HOME_OPEN_GRAPH_IMAGE_PATH;
    const imageUrl = resolveAbsoluteAssetUrl(siteUrl, rawCover);
    const imageMime = inferImageMimeType(imageUrl);
    const imageBytes = resolveLocalPublicFileSize(rawCover, siteUrl, publicDir);

    const lines = [
      "    <item>",
      `      <title>${escapeXml(title)}</title>`,
      `      <link>${escapeXml(articleUrl)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(articleUrl)}</guid>`,
      `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
      `      <description>${escapeXml(description)}</description>`,
      `      <dc:creator>${escapeXml(creator)}</dc:creator>`,
      ...categories.map(
        (category) => `      <category>${escapeXml(category)}</category>`,
      ),
      imageMime
        ? `      <media:content url="${escapeXml(imageUrl)}" medium="image" type="${escapeXml(imageMime)}" />`
        : `      <media:content url="${escapeXml(imageUrl)}" medium="image" />`,
      `      <media:thumbnail url="${escapeXml(imageUrl)}" />`,
    ];

    if (imageBytes !== undefined && imageBytes > 0 && imageMime) {
      lines.push(
        `      <enclosure url="${escapeXml(imageUrl)}" length="${imageBytes}" type="${escapeXml(imageMime)}" />`,
      );
    }

    lines.push("    </item>");
    return lines.join("\n");
  });

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">',
    "  <channel>",
    `    <title>${escapeXml(channelTitle)}</title>`,
    `    <link>${escapeXml(blogUrl)}</link>`,
    `    <description>${escapeXml(channelDescription)}</description>`,
    "    <language>en</language>",
    `    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />`,
    "    <image>",
    `      <url>${escapeXml(channelImageUrl)}</url>`,
    `      <title>${escapeXml(channelTitle)}</title>`,
    `      <link>${escapeXml(blogUrl)}</link>`,
    "    </image>",
    ...itemXmlBlocks,
    "  </channel>",
    "</rss>",
    "",
  ];

  return xmlLines.join("\n");
}

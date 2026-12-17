// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import en from "@trainingloadai/messages/docs/en.json";
import { describe, expect, it, vi } from "vitest";
import { RSS_FEED_CACHE_CONTROL, RSS_FEED_CONTENT_TYPE } from "@/lib/rss";

interface MockBlogPage {
  path: string;
  slugs: string[];
  data: {
    title: string;
    description?: string;
    author?: string;
    date?: string;
    tags?: string[];
    socialImage?: string;
    image?: string;
    draft?: boolean;
  };
}

const { realBlogPages, englishFileCount } = await vi.hoisted(async () => {
  const [{ default: nodeFs }, { default: nodePath }] = await Promise.all([
    import("node:fs"),
    import("node:path"),
  ]);
  const blogRoot = nodePath.join(process.cwd(), "content", "blog");

  function unquote(raw: string): string {
    const trimmed = raw.trim();
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      return trimmed.slice(1, -1);
    }
    return trimmed;
  }

  function parseFrontmatter(filePath: string): MockBlogPage["data"] {
    const source = nodeFs.readFileSync(filePath, "utf8");
    const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const block = match?.[1] ?? "";
    const readScalar = (key: string): string | undefined => {
      const line = block.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
      return line?.[1] ? unquote(line[1]) : undefined;
    };

    let tags: string[] | undefined;
    const inlineTags = block.match(/^tags:\s*(\[[\s\S]*?\])(?:\r?\n|$)/m)?.[1];
    if (inlineTags) {
      const normalized = inlineTags.replace(/,\s*\]/g, "]");
      tags = JSON.parse(normalized) as string[];
    }

    const draftRaw = readScalar("draft");
    return {
      title: readScalar("title") ?? "",
      description: readScalar("description"),
      author: readScalar("author"),
      date: readScalar("date"),
      tags,
      socialImage: readScalar("socialImage"),
      image: readScalar("image"),
      draft: draftRaw === "true" ? true : undefined,
    };
  }

  const loadedPages: MockBlogPage[] = [];
  let enCount = 0;

  for (const locale of ["en", "zh"]) {
    const localeDir = nodePath.join(blogRoot, locale);
    if (!nodeFs.existsSync(localeDir)) continue;
    for (const entry of nodeFs.readdirSync(localeDir).sort()) {
      if (!entry.endsWith(".mdx")) continue;
      const slug = entry.replace(/\.mdx$/, "");
      if (locale === "en") enCount += 1;
      loadedPages.push({
        path: `${locale}/${slug}`,
        slugs: [slug],
        data: parseFrontmatter(nodePath.join(localeDir, entry)),
      });
    }
  }

  return {
    realBlogPages: loadedPages,
    englishFileCount: enCount,
  };
});

vi.mock("@/.source", () => ({ blog: {} }));
vi.mock("fumadocs-core/source", () => ({
  loader: () => ({
    getPage(slug: string[], lang: string) {
      const key = slug.join("/");
      return (
        realBlogPages.find((page) => page.path === `${lang}/${key}`) ??
        realBlogPages.find((page) => page.path === `en/${key}`)
      );
    },
    getPages(lang?: string) {
      return lang
        ? realBlogPages.filter((page) => page.path.startsWith(`${lang}/`))
        : realBlogPages;
    },
    generateParams() {
      return realBlogPages.map((page) => ({
        lang: page.path.split("/")[0]!,
        slug: page.slugs,
      }));
    },
  }),
}));

import { GET, revalidate } from "@/app/rss.xml/route";

const ATOM_NS = "http://www.w3.org/2005/Atom";
const DC_NS = "http://purl.org/dc/elements/1.1/";
const MEDIA_NS = "http://search.yahoo.com/mrss/";
const RFC_822_UTC_PATTERN =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

describe("GET /rss.xml", () => {
  it("exports static generation config and serves valid RSS 2.0 XML for all English blog posts", async () => {
    expect(revalidate).toBe(false);

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(RSS_FEED_CONTENT_TYPE);
    expect(response.headers.get("cache-control")).toBe(RSS_FEED_CACHE_CONTROL);

    const xml = await response.text();
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    const channel = doc.querySelector("rss > channel");
    expect(channel).not.toBeNull();
    expect(channel?.querySelector("language")?.textContent).toBe("en");
    expect(
      channel
        ?.getElementsByTagNameNS(ATOM_NS, "link")[0]
        ?.getAttribute("href"),
    ).toBe("https://www.trainingload.ai/rss.xml");

    const items = [...doc.querySelectorAll("rss > channel > item")];
    expect(items).toHaveLength(englishFileCount);
    expect(englishFileCount).toBeGreaterThanOrEqual(10);

    // Zero Chinese articles or localized /zh/ or /en/ URLs mixed in.
    expect(xml).not.toContain("/zh/blog/");
    expect(xml).not.toContain("/en/blog/");
    expect(xml).not.toMatch(/[\u4e00-\u9fff]/);
    expect(xml).not.toContain('length="0"');

    const byLink = new Map(
      items.map((item) => [item.querySelector("link")?.textContent ?? "", item]),
    );

    // Message-backed posts must resolve their full English metadata from messages/docs/en.json.
    const hrvItem = byLink.get(
      "https://www.trainingload.ai/blog/hrv-numbers-by-age",
    );
    expect(hrvItem).toBeDefined();
    expect(hrvItem?.querySelector("title")?.textContent).toBe(
      en.hrvNumbersByAge.title,
    );
    expect(hrvItem?.querySelector("description")?.textContent).toBe(
      en.hrvNumbersByAge.metadata.description,
    );
    expect(
      hrvItem?.getElementsByTagNameNS(DC_NS, "creator")[0]?.textContent,
    ).toBe(en.hrvNumbersByAge.author);
    expect(hrvItem?.querySelector("pubDate")?.textContent).toBe(
      "Tue, 15 Dec 2026 00:00:00 GMT",
    );
    expect(
      [...(hrvItem?.querySelectorAll("category") ?? [])].map(
        (el) => el.textContent,
      ),
    ).toEqual(en.hrvNumbersByAge.metadata.keywords);
    expect(
      hrvItem
        ?.getElementsByTagNameNS(MEDIA_NS, "content")[0]
        ?.getAttribute("url"),
    ).toBe("https://www.trainingload.ai/og/blog-hrv-numbers-by-age.png");

    const zone2Item = byLink.get(
      "https://www.trainingload.ai/blog/zone-2-training-guide",
    );
    expect(zone2Item).toBeDefined();
    expect(zone2Item?.querySelector("title")?.textContent).toBe(
      en.zone2TrainingGuide.post.title,
    );
    expect(zone2Item?.querySelector("description")?.textContent).toBe(
      en.zone2TrainingGuide.post.description,
    );
    expect(
      zone2Item?.getElementsByTagNameNS(DC_NS, "creator")[0]?.textContent,
    ).toBe(en.zone2TrainingGuide.post.author);
    expect(
      zone2Item
        ?.getElementsByTagNameNS(MEDIA_NS, "content")[0]
        ?.getAttribute("url"),
    ).toBe("https://www.trainingload.ai/og/blog-zone-2-training-guide.png");

    // Every item must satisfy canonical HTTPS URL, RFC 822 UTC pubDate, media, enclosure, and category contracts.
    for (const item of items) {
      const link = item.querySelector("link")?.textContent ?? "";
      expect(link).toMatch(/^https:\/\/www\.trainingload\.ai\/blog\/[a-z0-9-]+$/);
      expect(item.querySelector("guid")?.getAttribute("isPermaLink")).toBe(
        "true",
      );
      expect(item.querySelector("guid")?.textContent).toBe(link);
      expect(item.querySelector("pubDate")?.textContent).toMatch(
        RFC_822_UTC_PATTERN,
      );
      expect(
        item.getElementsByTagNameNS(DC_NS, "creator")[0]?.textContent?.trim()
          .length,
      ).toBeGreaterThan(0);
      expect(item.querySelectorAll("category").length).toBeGreaterThan(0);

      const mediaContent = item.getElementsByTagNameNS(MEDIA_NS, "content")[0];
      const mediaThumb = item.getElementsByTagNameNS(MEDIA_NS, "thumbnail")[0];
      const enclosure = item.querySelector("enclosure");

      expect(mediaContent?.getAttribute("url")).toMatch(/^https:\/\//);
      expect(mediaContent?.getAttribute("medium")).toBe("image");
      expect(mediaContent?.getAttribute("type")).toMatch(
        /^image\/(png|jpeg|webp)$/,
      );
      expect(mediaThumb?.getAttribute("url")).toBe(
        mediaContent?.getAttribute("url"),
      );
      expect(enclosure?.getAttribute("url")).toBe(
        mediaContent?.getAttribute("url"),
      );
      expect(Number(enclosure?.getAttribute("length"))).toBeGreaterThan(0);
      expect(enclosure?.getAttribute("type")).toBe(
        mediaContent?.getAttribute("type"),
      );
    }
  });

  it("wires RSS auto-discovery into layout, home, blog index, and blog article metadata without dropping canonical or hreflang", () => {
    const metadataFiles = [
      "src/app/[lang]/layout.tsx",
      "src/app/[lang]/(home)/page.tsx",
      "src/app/[lang]/blog/page.tsx",
      "src/app/[lang]/blog/[...slug]/page.tsx",
    ];

    for (const relPath of metadataFiles) {
      const source = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      expect(source, `${relPath} must include rssFeedAlternates`).toContain(
        "types: rssFeedAlternates(siteUrl)",
      );
      expect(source, `${relPath} must preserve hreflang languages`).toContain(
        "languages:",
      );
    }
  });
});

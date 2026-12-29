import { docs, meta } from "@/.source";
import { loader } from "fumadocs-core/source";
import type * as PageTree from "fumadocs-core/page-tree";
import { createMDXSource } from "fumadocs-mdx/runtime/next";
import { i18n } from "@/lib/i18n";
import { renderLLMTextFromMarkdown } from "@/lib/llm-text";
import { parseMdxFrontmatter } from "@/lib/mdx-frontmatter.mjs";
import { isEnglishOnlyIndexedPath, localePrefix } from "@/lib/locale-url";

// See https://fumadocs.vercel.app/docs/headless/source-api for more info
export const source = loader({
  // it assigns a URL to your pages
  i18n,
  baseUrl: "/docs",
  source: createMDXSource(docs, meta),
});

type SourcePage = ReturnType<typeof source.getPages>[number];

function unprefixedDocsUrl(url: string, lang: string): string {
  const prefix = localePrefix(lang);
  if (prefix && url.startsWith(`${prefix}/`)) {
    return url.slice(prefix.length);
  }
  return url;
}

function filterTreeNodes(
  nodes: PageTree.Node[],
  lang: string,
): PageTree.Node[] {
  const filtered: PageTree.Node[] = [];
  for (const node of nodes) {
    if (node.type === "page") {
      if (isEnglishOnlyIndexedPath(unprefixedDocsUrl(node.url, lang))) {
        continue;
      }
      filtered.push(node);
      continue;
    }
    if (node.type === "folder") {
      const index =
        node.index &&
        !isEnglishOnlyIndexedPath(unprefixedDocsUrl(node.index.url, lang))
          ? node.index
          : undefined;
      const children = filterTreeNodes(node.children, lang);
      if (!index && children.length === 0 && node.children.length > 0) {
        continue;
      }
      filtered.push({
        ...node,
        ...(index ? { index } : { index: undefined }),
        children,
      });
      continue;
    }
    filtered.push(node);
  }
  return filtered;
}

function emptyDocsPageTree(): PageTree.Root {
  return { name: "", children: [] };
}

/** Recursively strip English-only pages from a non-English Fumadocs page tree (including fallback roots). */
export function filterDocsPageTree(
  tree: PageTree.Root | undefined,
  lang: string,
): PageTree.Root {
  if (!tree || !Array.isArray(tree.children)) {
    return emptyDocsPageTree();
  }
  if (lang === i18n.defaultLanguage) return tree;
  const children = filterTreeNodes(tree.children, lang);
  const fallback = tree.fallback
    ? filterDocsPageTree(tree.fallback, lang)
    : undefined;
  return {
    ...tree,
    children,
    fallback:
      fallback && (fallback.children.length > 0 || fallback.fallback)
        ? fallback
        : undefined,
  };
}

/** Return the docs page tree while hiding English-only pages from non-English sidebars. */
export function getDocsPageTree(lang: string): PageTree.Root {
  const tree = source.getPageTree(lang) as PageTree.Root | undefined;
  if (!tree) return emptyDocsPageTree();
  return filterDocsPageTree(tree, lang);
}

export async function getLLMText(page: SourcePage, siteUrl = "") {
  const raw = await page.data.getText("raw");
  const { body } = parseMdxFrontmatter(raw);
  return renderLLMTextFromMarkdown(
    {
      url: page.url,
      title: page.data.title,
      description: page.data.description,
      markdown: body,
    },
    siteUrl,
  );
}

import { loadDocsMarkdownFromDisk } from "@/lib/docs-markdown-disk";

function getSiteUrl() {
  return (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ lang: string; slug?: string[] }> },
) {
  const { lang, slug = [] } = await context.params;
  const siteUrl = getSiteUrl();
  const loaded = await loadDocsMarkdownFromDisk({
    lang,
    slug,
    siteUrl,
  });
  if (!loaded) {
    return new Response("Not Found", { status: 404 });
  }

  const canonical = `${siteUrl}${loaded.pageUrl}`;
  return new Response(loaded.markdown, {
    headers: {
      "cache-control": "public, max-age=3600, s-maxage=86400",
      "content-language": loaded.contentLanguage,
      "content-type": "text/markdown; charset=utf-8",
      link: `<${canonical}>; rel="canonical"`,
      "x-robots-tag": "noindex, follow",
    },
  });
}

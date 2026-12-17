import { getNativeBlogPages } from "@/lib/blog-source";
import {
  buildBlogRssFeed,
  getRssSiteUrl,
  RSS_FEED_CACHE_CONTROL,
  RSS_FEED_CONTENT_TYPE,
} from "@/lib/rss";

export const revalidate = false;

export async function GET() {
  const posts = getNativeBlogPages("en");
  const xml = buildBlogRssFeed(posts, {
    siteUrl: getRssSiteUrl(),
  });

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": RSS_FEED_CONTENT_TYPE,
      "Cache-Control": RSS_FEED_CACHE_CONTROL,
    },
  });
}

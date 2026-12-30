import { defaultDocsSearchRuntime } from "@/lib/docs-search-runtime";

export async function GET(request: Request) {
  return defaultDocsSearchRuntime.handleGet(request);
}

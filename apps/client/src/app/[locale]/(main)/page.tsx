import { Suspense } from "react";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
// Use a dedicated Home client-boundary provider aliased as RouteIntlProvider so
// `(main)/page` stays out of the shared `RouteIntlClientProvider` manifest entry
// used by `(auth)/layout` and `(main)/layout`.
import { HomeRouteIntlProvider as RouteIntlProvider } from "./_home/HomeRouteIntlProvider";
import { HOME_INTL_PATHS } from "@/i18n/route-messages";
import { getV2HomeServer } from "@/server/v2-home-server";
import V2HomePageClient from "./home/V2HomePageClient";
import { HomePageSkeleton } from "./_home/HomePageSkeleton";

export default function LocaleHomePage() {
  return (
    <RouteIntlProvider paths={HOME_INTL_PATHS}>
      <Suspense fallback={<HomePageSkeleton />}>
        <HomeWithServerData />
      </Suspense>
    </RouteIntlProvider>
  );
}

async function HomeWithServerData() {
  try {
    const [requestHeaders, locale] = await Promise.all([
      headers(),
      getLocale(),
    ]);
    const initialData = await getV2HomeServer(requestHeaders, locale);

    return <V2HomePageClient initialData={initialData} />;
  } catch (error) {
    console.error("[home:page] server render failed", error);
    throw error;
  }
}

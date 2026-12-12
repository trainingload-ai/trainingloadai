import { Suspense } from "react";
import { headers } from "next/headers";
import { RouteIntlProvider } from "@/components/i18n/RouteIntlProvider";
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
    const requestHeaders = await headers();
    const initialData = await getV2HomeServer(requestHeaders);

    return <V2HomePageClient initialData={initialData} />;
  } catch (error) {
    console.error("[home:page] server render failed", error);
    throw error;
  }
}

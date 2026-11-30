"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { LocalePreferenceSync } from "@/components/locale-preference-sync";
import { AnalyticsProvider } from "./AnalyticsProvider";
import { GoogleAnalytics } from "./GoogleAnalytics";

export function ApplicationEffects() {
  const pathname = usePathname();
  // The development gallery must mount without authenticating or recording a visit.
  if (
    process.env.NODE_ENV === "development" &&
    pathname?.endsWith("/coach-preview")
  )
    return null;
  return (
    <>
      <LocalePreferenceSync />
      <Suspense fallback={null}>
        <AnalyticsProvider />
      </Suspense>
      <GoogleAnalytics />
    </>
  );
}

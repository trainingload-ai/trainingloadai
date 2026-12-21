"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { trackMarketingPageView } from "@/lib/analytics";
import { initializeDocsPostHog } from "@/lib/posthog-client";

export function AnalyticsProvider({ locale }: { locale: string }) {
  const pathname = usePathname();

  useEffect(() => {
    initializeDocsPostHog();
  }, []);

  useEffect(() => {
    if (!pathname) return;

    trackMarketingPageView({
      locale,
      page_path: pathname,
    });
  }, [locale, pathname]);

  return null;
}

"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackMarketingPageView } from "@/lib/analytics";
import { initializeDocsPostHog } from "@/lib/posthog-client";

export function AnalyticsProvider({ locale }: { locale: string }) {
  const previous = useRef<string | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    initializeDocsPostHog();
  }, []);

  useEffect(() => {
    if (!pathname || previous.current === pathname) return;
    previous.current = pathname;

    trackMarketingPageView({
      locale,
      page_path: pathname,
    });
  }, [locale, pathname]);

  return null;
}

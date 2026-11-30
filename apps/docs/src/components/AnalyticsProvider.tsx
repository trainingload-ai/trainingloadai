"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { trackMarketingPageView } from "@/lib/analytics";
import { initializeClarity } from "@/lib/clarity-client";

export function AnalyticsProvider({ locale }: { locale: string }) {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;

    void initializeClarity();
    trackMarketingPageView({
      locale,
      page_path: pathname,
    });
  }, [locale, pathname]);

  return null;
}

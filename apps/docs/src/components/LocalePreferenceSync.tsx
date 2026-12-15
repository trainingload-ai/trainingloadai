"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { canSwitchLocale } from "@/lib/locale-options";
import {
  persistLocalePreference,
  type DocsLocale,
} from "@/lib/locale-preference";

export function LocalePreferenceSync() {
  const locale = useLocale() as DocsLocale;
  const switchable = canSwitchLocale(usePathname());

  useEffect(() => {
    if (switchable) persistLocalePreference(locale);
  }, [locale, switchable]);

  return null;
}

"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { I18nProviderProps } from "fumadocs-ui/i18n";
import { buildLocalePathname, isDocsLocale } from "@/lib/locale-options";
import { persistLocalePreference } from "@/lib/locale-preference";

export function DocsRootProvider({
  children,
  i18n,
}: {
  children: ReactNode;
  i18n: I18nProviderProps;
}) {
  const router = useRouter();

  const changeLocale = (locale: string) => {
    if (!isDocsLocale(locale)) return;

    const nextPath = buildLocalePathname(window.location.pathname, locale);
    if (!nextPath) return;
    persistLocalePreference(locale);
    router.push(`${nextPath}${window.location.search}`);
  };

  return (
    <RootProvider
      search={{ preload: false }}
      theme={{
        enabled: true,
        // Shared with the critical image preload bootstrap.
        storageKey: "theme",
        defaultTheme: "system",
        enableSystem: true,
      }}
      i18n={{ ...i18n, onLocaleChange: changeLocale }}
    >
      {children}
    </RootProvider>
  );
}

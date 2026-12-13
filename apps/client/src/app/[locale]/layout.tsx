import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";
import { ReactScan } from "../ReactScan";
import "@/app/globals.css";
import "@fontsource-variable/inter";
import interLatinFontUrl from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2";
import { AnalyticsProvider } from "@/components/analytics/AnalyticsProvider";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";
import QueryProvider from "@/providers/QueryProvider";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "next-themes";
import { getMessages } from "next-intl/server";
import { pickMessages } from "@/i18n/messages";
import { ROOT_INTL_PATHS } from "@/i18n/route-messages";
import { LocalePreferenceSync } from "@/components/locale-preference-sync";
import { DEFAULT_RENDER_TIME_ZONE } from "@/i18n/config";
import { RootIntlClientProvider } from "@/components/i18n/RootIntlClientProvider";
import { DesktopWindowFrame } from "@/components/layout/DesktopWindowFrame";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// The app subdomain contains account, authentication, and user-specific data.
// Keep it accessible to users while preventing search engines from indexing
// duplicate locale shells or private application routes.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

const CJK_LOCALES = new Set(["zh", "zh-hant", "ja", "ko"]);

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  // Ensure that the incoming `locale` is valid
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  // Skip preloading the 47.5 KB Latin variable font on CJK locales so
  // critical 4G bandwidth goes to route CSS/JS; @font-face still loads Latin
  // glyphs and tabular numerals on demand.
  const shouldPreloadLatinFont =
    !CJK_LOCALES.has(locale) &&
    typeof interLatinFontUrl === "string" &&
    interLatinFontUrl.length > 0;

  // Ship only the minimal root shell dictionary here; route subtrees layer
  // their own namespaces via <RouteIntlProvider> without duplicating root copy.
  const messages = pickMessages(await getMessages(), ROOT_INTL_PATHS);

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {shouldPreloadLatinFont ? (
          <link
            rel="preload"
            href={interLatinFontUrl}
            as="font"
            type="font/woff2"
            crossOrigin="anonymous"
          />
        ) : null}
      </head>
      <body className="">
        {process.env.NODE_ENV !== "production" &&
        process.env.NEXT_PUBLIC_REACT_SCAN === "true" ? (
          <ReactScan />
        ) : null}
        <QueryProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            enableColorScheme
            disableTransitionOnChange
          >
            <RootIntlClientProvider
              locale={locale}
              messages={messages}
              timeZone={DEFAULT_RENDER_TIME_ZONE}
            >
              <LocalePreferenceSync />
              <Suspense fallback={null}>
                <AnalyticsProvider />
              </Suspense>
              <DesktopWindowFrame>{children}</DesktopWindowFrame>
            </RootIntlClientProvider>
            <Toaster position="top-center" />
            <GoogleAnalytics />
          </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  );
}

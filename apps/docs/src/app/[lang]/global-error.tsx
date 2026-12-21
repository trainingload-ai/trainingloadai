"use client";

import { RootProvider } from "fumadocs-ui/provider/next";
import { NextIntlClientProvider } from "next-intl";
import { Suspense, useEffect } from "react";

import "@/app/global.css";
import { CustomHeader } from "@/components/CustomHeader";
import { SiteErrorState } from "@/components/site-error-state";
import { capturePostHogException } from "@/lib/posthog-client";
import enMessages from "../../../../../packages/messages/docs/en.json";
import { docsFontVariables } from "@/lib/docs-fonts";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    capturePostHogException(error, {
      boundary: "docs-global",
      ...(error.digest ? { digest: error.digest } : {}),
    });
  }, [error]);
  return (
    <html lang="en" className={docsFontVariables} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col font-sans">
        <NextIntlClientProvider
          locale="en"
          messages={{
            nav: enMessages.nav,
            header: enMessages.header,
            banner: { release: enMessages.banner.release },
            runningPlanPages: { labels: enMessages.runningPlanPages.labels },
            SiteError: enMessages.SiteError,
          }}
        >
          <RootProvider
            search={{ enabled: false }}
            theme={{
              enabled: true,
              defaultTheme: "system",
              enableSystem: true,
            }}
          >
            <Suspense
              fallback={
                <div className="sticky top-0 z-50 h-16 w-full border-b border-border bg-background/90 backdrop-blur-md" />
              }
            >
              <CustomHeader />
            </Suspense>
            <main id="main-content" tabIndex={-1} className="flex-1">
              <SiteErrorState
                kind="server-error"
                digest={error.digest}
                onRetry={reset}
              />
            </main>
          </RootProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

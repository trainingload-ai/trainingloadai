"use client";

import { useEffect, useMemo } from "react";
import { ThemeProvider } from "next-themes";

import "@/app/globals.css";
import { ClientErrorView } from "@/components/ClientAppErrorView";
import { captureException } from "@/lib/analytics";
import { extractErrorRequestId } from "@/lib/request-id";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const requestId = useMemo(() => extractErrorRequestId(error), [error]);

  useEffect(() => {
    console.error(error);
    captureException(error, {
      boundary: "locale-global",
      ...(error.digest ? { digest: error.digest } : {}),
      ...(requestId ? { requestId } : {}),
    });
  }, [error, requestId]);

  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          enableColorScheme
          disableTransitionOnChange
        >
          <ClientErrorView error={error} reset={reset} requestId={requestId} />
        </ThemeProvider>
      </body>
    </html>
  );
}

"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { ThemeProvider } from "next-themes";

import "@/app/globals.css";
import { McpCopyButton } from "@/components/mcp/McpCopyButton";
import { captureException } from "@/lib/analytics";
import { extractErrorRequestId } from "@/lib/request-id";

export default function RootGlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const requestId = useMemo(() => extractErrorRequestId(error), [error]);
  const primaryRef = requestId || error.digest;

  useEffect(() => {
    console.error("Root application error", error);
    captureException(error, {
      boundary: "root-global",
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
          <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
            <section className="w-full max-w-lg rounded-card bg-card p-6 shadow-card">
              <p className="text-sm font-medium text-destructive">
                Application error
              </p>
              <h1 className="mt-2 text-2xl font-semibold">
                The page could not be displayed
              </h1>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Please try again. If the problem continues, return to the home
                page.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={reset}
                  className="rounded-control bg-primary px-4 py-2 text-body font-medium text-primary-foreground"
                >
                  Try again
                </button>
                <Link
                  href="/"
                  className="rounded-control bg-secondary px-4 py-2 text-body font-medium text-secondary-foreground hover:bg-muted"
                >
                  Home
                </Link>
              </div>
              {primaryRef ? (
                <div className="mt-5 space-y-2 rounded-surface bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-mobile-caption pc:text-xs font-medium text-muted-foreground">
                      {requestId ? "Request ID" : "Reference"}
                    </span>
                    <McpCopyButton
                      value={primaryRef}
                      label="Copy"
                      copiedLabel="Copied"
                      failedLabel="Copy failed"
                      size="xs"
                      variant="ghost"
                    />
                  </div>
                  <p className="break-all font-mono text-mobile-caption pc:text-xs text-foreground">
                    {primaryRef}
                  </p>
                  {error.digest && requestId && error.digest !== requestId ? (
                    <p className="break-all font-mono text-mobile-caption pc:text-xs text-muted-foreground">
                      Reference: {error.digest}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>
          </main>
        </ThemeProvider>
      </body>
    </html>
  );
}

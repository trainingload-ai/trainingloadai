"use client";

import { useEffect } from "react";
import { ThemeProvider } from "next-themes";

import "@/app/globals.css";
import { ClientErrorView } from "@/components/ClientAppErrorView";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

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
          <ClientErrorView error={error} reset={reset} />
        </ThemeProvider>
      </body>
    </html>
  );
}

"use client";

import { ThemeProvider } from "next-themes";

import "@/app/globals.css";
import { ClientNotFoundView } from "@/components/ClientAppErrorView";

export default function RootNotFound() {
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
          <ClientNotFoundView />
        </ThemeProvider>
      </body>
    </html>
  );
}

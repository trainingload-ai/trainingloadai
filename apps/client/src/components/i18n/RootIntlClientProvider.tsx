"use client";

import {
  NextIntlClientProvider,
  type AbstractIntlMessages,
} from "next-intl";
import interLatinExtFontUrl from "@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2";
import interLatinFontUrl from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2";

// Reference the self-hosted Inter Variable subsets from the root client chunk
// so webpack emits them into `.next/static/media/` with the exact build hashes
// inlined by `[locale]/layout.tsx`.
export const INTER_VARIABLE_FONT_ASSETS = [
  interLatinExtFontUrl,
  interLatinFontUrl,
] as const;

/**
 * Dedicated client boundary for the root `[locale]/layout.tsx`.
 * Keeps root i18n hydration bound to the `[locale]/layout` chunk group rather
 * than sharing `next-intl`'s direct `NextIntlClientProvider` reference with
 * `(main)/page` in Next.js's merged `app/[locale]` client-reference manifest.
 */
export function RootIntlClientProvider({
  locale,
  messages,
  timeZone,
  children,
}: {
  locale: string;
  messages: AbstractIntlMessages;
  timeZone: string;
  children: React.ReactNode;
}) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={timeZone}
    >
      {children}
    </NextIntlClientProvider>
  );
}

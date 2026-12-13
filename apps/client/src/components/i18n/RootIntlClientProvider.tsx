"use client";

import {
  NextIntlClientProvider,
  type AbstractIntlMessages,
} from "next-intl";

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

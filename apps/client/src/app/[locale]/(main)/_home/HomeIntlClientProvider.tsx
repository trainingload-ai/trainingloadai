"use client";

import { useMemo } from "react";
import {
  NextIntlClientProvider,
  useLocale,
  useMessages,
  useTimeZone,
  type AbstractIntlMessages,
} from "next-intl";
import { mergeMessages } from "@/i18n/messages";

/**
 * Home-route-local client i18n wrapper.
 * Because `app/[locale]/(main)/page` shares the `app/[locale]` client-reference
 * manifest group with `(auth)/layout` and `(main)/layout`, keeping `(main)/page`
 * off the shared `RouteIntlClientProvider` prevents `(main)/page` chunks from
 * leaking into `/login`, `/setup`, and other routes.
 */
export function HomeIntlClientProvider({
  messages,
  children,
}: {
  messages: AbstractIntlMessages;
  children: React.ReactNode;
}) {
  const parentMessages = useMessages();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const mergedMessages = useMemo(
    () => mergeMessages(parentMessages, messages),
    [parentMessages, messages],
  );

  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone={timeZone}
      messages={mergedMessages}
    >
      {children}
    </NextIntlClientProvider>
  );
}

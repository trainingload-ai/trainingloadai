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
 * Auth-route-group client i18n wrapper.
 * Because `app/[locale]/(auth)/layout` and `app/[locale]/(main)/layout` both
 * normalize to the `app/[locale]` client-reference manifest group, keeping
 * `(auth)/layout` off the shared `RouteIntlClientProvider` prevents `(main)/layout`
 * (`MainAppShell`, sidebar, coach panel) chunks from leaking into `/login` and `/setup`.
 */
export function AuthIntlClientProvider({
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

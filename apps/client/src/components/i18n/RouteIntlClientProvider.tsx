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

export function RouteIntlClientProvider({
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

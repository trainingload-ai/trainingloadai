"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { trackMarketingEvent } from "@/lib/analytics";

export function TrackedLink({
  eventName,
  eventProperties,
  ...linkProps
}: Omit<ComponentProps<typeof Link>, "href" | "onClick"> & {
  href: string;
  eventName: string;
  eventProperties?: Record<
    string,
    string | number | boolean | null | undefined
  >;
}) {
  if (eventName === "download_clicked") {
    // Downloads must keep native anchor navigation (no route prefetch).
    return (
      <a
        href={linkProps.href}
        className={linkProps.className}
        target={linkProps.target}
        rel={linkProps.rel}
        onClick={() => trackMarketingEvent(eventName, eventProperties)}
      >
        {linkProps.children}
      </a>
    );
  }
  return (
    <Link
      {...linkProps}
      onClick={() => trackMarketingEvent(eventName, eventProperties)}
    />
  );
}

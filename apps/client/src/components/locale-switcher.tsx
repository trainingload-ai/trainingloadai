"use client";
import { useLocale } from "next-intl";
import {
  Locale,
  localeNativeLabel,
  routing,
} from "@/i18n/routing";
import { usePathname, useRouter } from "@/i18n/navigation";
import LocaleSwitcherSelect from "./locale-switcher-select";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useTransition } from "react";
import { useParams } from "next/navigation";
import { persistLocalePreference } from "@/lib/locale-preference";
import {
  localeNavigationHref,
  localeNavigationQuery,
  replaceBrowserLocation,
} from "@/lib/locale-navigation";

export default function LocaleSwitcher({
  ariaLabel,
  reloadOnLocaleChange = false,
  inCollapsedSidebar,
}: {
  ariaLabel: string;
  inCollapsedSidebar?: boolean;
  reloadOnLocaleChange?: boolean;
}) {
  const locale = useLocale();

  const router = useRouter();
  const [, startTransition] = useTransition();
  const pathname = usePathname();
  const params = useParams();
  function onSelectChange(value: string) {
    const nextLocale = value as Locale;
    persistLocalePreference(nextLocale);
    if (reloadOnLocaleChange) {
      replaceBrowserLocation(
        localeNavigationHref(nextLocale, pathname, window.location.search),
      );
      return;
    }
    startTransition(() => {
      router.replace(
        {
          pathname,
          // @ts-expect-error -- The current route params match the current pathname.
          params,
          query: localeNavigationQuery(window.location.search),
        },
        { locale: nextLocale },
      );
    });
  }

  return (
    <LocaleSwitcherSelect
      ariaLabel={ariaLabel}
      defaultValue={locale}
      inCollapsedSidebar={inCollapsedSidebar}
    >
      {routing.locales.map((cur) => (
        <DropdownMenuItem key={cur} onClick={() => onSelectChange(cur)}>
          {localeNativeLabel(cur)}
        </DropdownMenuItem>
      ))}
    </LocaleSwitcherSelect>
  );
}

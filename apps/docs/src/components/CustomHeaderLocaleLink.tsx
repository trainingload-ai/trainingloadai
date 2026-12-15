"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { HeaderLocaleSwitcher } from "./HeaderLocaleSwitcher";
import { buildLocalePathname, canSwitchLocale } from "@/lib/locale-options";
import {
  persistLocalePreference,
  type DocsLocale,
} from "@/lib/locale-preference";

type CustomHeaderLocaleSwitcherProps = {
  lang: string;
  pathname: string;
  showIcon?: boolean;
};

function CustomHeaderLocaleSwitcherWithQuery({
  lang,
  pathname,
  showIcon = false,
}: CustomHeaderLocaleSwitcherProps) {
  const searchParams = useSearchParams();
  return (
    <HeaderLocaleSwitcher
      lang={lang}
      pathname={pathname}
      query={searchParams.toString()}
      showIcon={showIcon}
    />
  );
}

/**
 * Isolates `useSearchParams()` inside a leaf Suspense boundary so the header
 * and release banner render directly into SSG HTML without triggering a
 * top-level header fallback or layout shift during hydration.
 */
export function CustomHeaderLocaleSwitcher({
  lang,
  pathname,
  showIcon = false,
}: CustomHeaderLocaleSwitcherProps) {
  return (
    <Suspense
      fallback={
        <HeaderLocaleSwitcher
          lang={lang}
          pathname={pathname}
          query=""
          showIcon={showIcon}
        />
      }
    >
      <CustomHeaderLocaleSwitcherWithQuery
        lang={lang}
        pathname={pathname}
        showIcon={showIcon}
      />
    </Suspense>
  );
}

type CustomHeaderLocaleLinkProps = {
  targetLang: DocsLocale;
  pathname: string;
  active: boolean;
  label: string;
  className: string;
  onSelect: () => void;
};

function buildTargetHref(
  pathname: string,
  targetLang: DocsLocale,
  query: string,
) {
  const nextPath = buildLocalePathname(pathname, targetLang);
  if (!nextPath) return null;
  return query ? `${nextPath}?${query}` : nextPath;
}

function CustomHeaderLocaleLinkContent({
  href,
  targetLang,
  active,
  label,
  className,
  onSelect,
}: Omit<CustomHeaderLocaleLinkProps, "pathname"> & { href: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "true" : undefined}
      onClick={(event) => {
        if (!canSwitchLocale(window.location.pathname)) {
          event.preventDefault();
          return;
        }
        persistLocalePreference(targetLang);
        onSelect();
      }}
      className={className}
    >
      {label}
    </Link>
  );
}

function CustomHeaderLocaleLinkWithQuery({
  pathname,
  ...rest
}: CustomHeaderLocaleLinkProps) {
  const searchParams = useSearchParams();
  const href = buildTargetHref(
    pathname,
    rest.targetLang,
    searchParams.toString(),
  );

  return href ? <CustomHeaderLocaleLinkContent {...rest} href={href} /> : null;
}

export function CustomHeaderLocaleLink(props: CustomHeaderLocaleLinkProps) {
  const fallbackHref = buildTargetHref(props.pathname, props.targetLang, "");
  if (!fallbackHref) return null;

  return (
    <Suspense
      fallback={
        <CustomHeaderLocaleLinkContent
          targetLang={props.targetLang}
          active={props.active}
          label={props.label}
          className={props.className}
          onSelect={props.onSelect}
          href={fallbackHref}
        />
      }
    >
      <CustomHeaderLocaleLinkWithQuery {...props} />
    </Suspense>
  );
}

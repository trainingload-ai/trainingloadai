"use client";

import type * as PageTree from "fumadocs-core/page-tree";
import FumadocsLink from "fumadocs-core/link";
import {
  LanguageToggle,
  LanguageToggleText,
} from "fumadocs-ui/components/layout/language-toggle";
import {
  SidebarFolder,
  SidebarFolderContent,
  SidebarFolderLink,
  SidebarFolderTrigger,
  type SidebarComponents,
} from "fumadocs-ui/components/layout/sidebar";
import { ChevronDown, ExternalLink, Languages } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { i18n } from "@/lib/i18n";

const DEFAULT_LOCALE_PREFIX = `/${i18n.defaultLanguage}`;

const sidebarLinkClass = [
  "relative flex min-h-9 flex-row items-center gap-2 rounded-control px-3 py-2",
  "ps-(--sidebar-item-offset) text-start text-muted-foreground",
  "[overflow-wrap:anywhere] [&_svg]:size-4 [&_svg]:shrink-0",
  "text-sm font-medium transition-colors hover:bg-muted hover:text-foreground",
  "data-[active=true]:bg-brand data-[active=true]:text-brand-foreground",
].join(" ");

function useMounted() {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}

/**
 * Strip the hidden default locale prefix (e.g. "/en/docs/..." -> "/docs/...")
 * and trailing slashes so SSR rewritten paths match client browser paths and
 * Fumadocs page-tree URLs without hydration mismatches or post-hydration CLS.
 */
export function normalizeDocsPathname(pathname: string): string {
  const trimmed =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  if (trimmed === DEFAULT_LOCALE_PREFIX) {
    return "/";
  }
  if (trimmed.startsWith(`${DEFAULT_LOCALE_PREFIX}/`)) {
    return trimmed.slice(DEFAULT_LOCALE_PREFIX.length);
  }
  return trimmed;
}

export function isExactDocsPath(url: string, pathname: string): boolean {
  return normalizeDocsPathname(pathname) === normalizeDocsPathname(url);
}

function isCurrentPath(url: string, pathname: string): boolean {
  const normalizedUrl = normalizeDocsPathname(url);
  const normalizedPathname = normalizeDocsPathname(pathname);
  return (
    normalizedPathname === normalizedUrl ||
    normalizedPathname.startsWith(`${normalizedUrl}/`)
  );
}

export function folderContainsPath(
  folder: PageTree.Folder,
  pathname: string,
): boolean {
  if (folder.index && isCurrentPath(folder.index.url, pathname)) return true;

  return folder.children.some((child) => {
    if (child.type === "page") return isCurrentPath(child.url, pathname);
    if (child.type === "folder") return folderContainsPath(child, pathname);
    return false;
  });
}

function StaticSidebarLink({
  href,
  icon,
  external,
  children,
  folder,
  open,
  active,
}: {
  href: string;
  icon?: ReactNode;
  external?: boolean;
  children: ReactNode;
  folder?: boolean;
  open?: boolean;
  active?: boolean;
}) {
  return (
    <FumadocsLink
      href={href}
      external={external}
      prefetch={false}
      data-active={active ? "true" : "false"}
      className={`${sidebarLinkClass} ${folder ? "w-full" : ""}`}
    >
      {icon ?? (external ? <ExternalLink aria-hidden="true" /> : null)}
      {children}
      {folder ? (
        <ChevronDown
          aria-hidden="true"
          className={`ms-auto transition-transform ${open ? "" : "-rotate-90"}`}
        />
      ) : null}
    </FumadocsLink>
  );
}

function DocsSidebarItem({ item }: { item: PageTree.Item }) {
  const pathname = usePathname();
  const active = isExactDocsPath(item.url, pathname);

  return (
    <StaticSidebarLink
      href={item.url}
      icon={item.icon}
      external={item.external}
      active={active}
    >
      {item.name}
    </StaticSidebarLink>
  );
}

function DocsSidebarFolder({
  item,
  children,
}: {
  item: PageTree.Folder;
  level: number;
  children: ReactNode;
}) {
  const mounted = useMounted();
  const pathname = usePathname();
  const open = Boolean(item.defaultOpen) || folderContainsPath(item, pathname);
  const indexActive = item.index
    ? isExactDocsPath(item.index.url, pathname)
    : false;

  return (
    <SidebarFolder defaultOpen={open}>
      {item.index ? (
        mounted ? (
          <SidebarFolderLink
            href={item.index.url}
            external={item.index.external}
            prefetch={false}
            className="min-h-9 rounded-control px-3 py-2 text-sm font-medium data-[active=true]:bg-brand data-[active=true]:text-brand-foreground"
          >
            {item.icon}
            {item.name}
          </SidebarFolderLink>
        ) : (
          <StaticSidebarLink
            href={item.index.url}
            icon={item.icon}
            external={item.index.external}
            folder
            open={open}
            active={indexActive}
          >
            {item.name}
          </StaticSidebarLink>
        )
      ) : (
        <SidebarFolderTrigger className="min-h-9 rounded-control px-3 py-2 text-sm font-medium">
          {item.icon}
          {item.name}
        </SidebarFolderTrigger>
      )}
      <SidebarFolderContent>{children}</SidebarFolderContent>
    </SidebarFolder>
  );
}

export const docsSidebarComponents: Partial<SidebarComponents> = {
  Item: DocsSidebarItem,
  Folder: DocsSidebarFolder,
};

export function DocsSidebarFooter() {
  const t = useTranslations("header");

  return (
    <div data-docs-sidebar-footer className="flex items-center gap-1.5">
      <LanguageToggle className="h-9 min-w-0 gap-2 rounded-control! px-2.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary data-[state=open]:text-foreground">
        <Languages aria-hidden="true" className="size-4 shrink-0" />
        <LanguageToggleText className="truncate text-xs font-medium" />
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
      </LanguageToggle>
      <ThemeSwitcher groupLabel={t("theme")} />
    </div>
  );
}

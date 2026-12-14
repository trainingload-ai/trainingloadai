"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { getWorkspaceBreadcrumb } from "@/components/Sidebar/training-navigation";
import { cn } from "@/lib/utils";

export function WorkspaceBreadcrumb({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  const pathname = usePathname();
  const sidebarT = useTranslations("sidebar");
  const desktopT = useTranslations("desktopChrome");

  const breadcrumb = getWorkspaceBreadcrumb(pathname);
  if (!breadcrumb || !pathname) return null;

  const parentLabel = sidebarT(breadcrumb.parentKey);
  const currentLabel =
    breadcrumb.current.namespace === "sidebar"
      ? sidebarT(breadcrumb.current.key)
      : desktopT(breadcrumb.current.key);

  return (
    <nav
      aria-label={desktopT("breadcrumbLabel")}
      style={style}
      className={cn(
        "workspace-breadcrumb min-w-0 shrink overflow-hidden px-1",
        className,
      )}
    >
      <ol className="flex min-w-0 items-center gap-2 text-body leading-none">
        <li className="shrink-0">
          <Link
            href={breadcrumb.parentHref}
            className="inline-flex items-center whitespace-nowrap rounded-xs font-medium text-muted-foreground transition-colors hover:text-foreground hover:underline underline-offset-4 focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {parentLabel}
          </Link>
        </li>
        <li className="min-w-0">
          <Link
            href={pathname}
            aria-current="page"
            className="inline-flex min-w-0 truncate rounded-xs font-semibold text-foreground focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {currentLabel}
          </Link>
        </li>
      </ol>
    </nav>
  );
}

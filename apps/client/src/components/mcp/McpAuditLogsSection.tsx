"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { McpAuditLogEntry } from "@/api/mcp-tokens";
import { McpAuditLogsSkeleton } from "./McpSkeletons";

const localAuditTime = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatMcpShortDateTime(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return localAuditTime.format(parsed);
}

export function formatMcpShortDate(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return localAuditTime.format(parsed).slice(0, 10);
}

export function McpAuditLogsSection({
  items,
  isLoading,
  isError,
  collapsible = false,
  resolveOAuthClientLabel,
}: {
  items: McpAuditLogEntry[];
  isLoading: boolean;
  isError: boolean;
  collapsible?: boolean;
  resolveOAuthClientLabel?: (label: string | null) => string | null;
}) {
  const t = useTranslations("McpHub");
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [expanded, setExpanded] = useState(!collapsible);

  const formatAuditAuthLabel = (item: McpAuditLogEntry) => {
    if (item.authType === "personal_access_token") {
      if (item.clientLabel && item.tokenPrefix) {
        return t("activity.authTypes.pat", {
          name: item.clientLabel,
          prefix: item.tokenPrefix,
        });
      }
      return t("activity.authTypes.patFallback");
    }
    if (item.authType === "oauth2") {
      const name = resolveOAuthClientLabel
        ? resolveOAuthClientLabel(item.clientLabel)
        : item.clientLabel;
      return name
        ? t("activity.authTypes.oauth", { name })
        : t("activity.authTypes.oauthFallback");
    }
    return t("activity.authTypes.unknown");
  };

  const renderAuditStatusBadge = (status: "success" | "denied" | "error") => {
    if (status === "success") {
      return <Badge variant="success">{t("activity.statuses.success")}</Badge>;
    }
    if (status === "denied") {
      return <Badge variant="warning">{t("activity.statuses.denied")}</Badge>;
    }
    return <Badge variant="destructive">{t("activity.statuses.error")}</Badge>;
  };

  const body = isError ? (
    <p role="alert">{t("loadFailed")}</p>
  ) : isLoading ? (
    <McpAuditLogsSkeleton label={t("activity.loading")} />
  ) : !items.length ? (
    <p className="rounded-control bg-neutral-100 p-4 text-sm text-muted-foreground dark:bg-muted/45">
      {t("activity.empty")}
    </p>
  ) : (
    <ol className="divide-y divide-divider rounded-control bg-neutral-100 px-4 text-xs dark:bg-muted/45">
      {items.slice(0, showAllLogs ? 20 : 3).map((entry) => (
        <li
          key={entry.id}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[7.5rem_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.25fr)_auto]"
        >
          <time
            className="whitespace-nowrap tabular-nums text-muted-foreground"
            dateTime={entry.occurredAt}
          >
            {formatMcpShortDateTime(entry.occurredAt)}
          </time>
          <code className="col-span-full row-start-2 sm:col-auto sm:row-auto">
            {entry.toolName}
          </code>
          <span className="col-span-full text-muted-foreground sm:col-auto">
            {formatAuditAuthLabel(entry)}
          </span>
          <span className="col-span-full flex min-w-0 flex-wrap items-center gap-1 empty:hidden sm:col-auto sm:justify-end sm:empty:flex">
            {entry.errorCode === "INVALID_REQUEST" && (
              <span>{t("activity.invalid")}</span>
            )}
            {entry.errorCode === "INSUFFICIENT_SCOPE" && (
              <span>{t("activity.missing")}</span>
            )}
            {entry.errorCode === "NOT_FOUND" && (
              <span>{t("activity.notFound")}</span>
            )}
            {entry.errorCode && (
              <code className="text-muted-foreground">{entry.errorCode}</code>
            )}
          </span>
          <span className="col-start-2 row-start-1 justify-self-end sm:col-start-5 sm:row-start-1">
            {renderAuditStatusBadge(entry.status)}
          </span>
        </li>
      ))}
    </ol>
  );

  if (collapsible) {
    return (
      <section className="min-w-0 border-t border-divider pt-1">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="flex min-h-12 flex-1 items-center gap-3 rounded-control px-1 py-2 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-base font-semibold">
                {t("activity.title")}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("activity.description")}
              </span>
            </span>
            <HugeIcon
              icon={ArrowRight01Icon}
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                expanded && "rotate-90",
              )}
            />
          </button>
          {expanded && items.length > 3 ? (
            <button
              className="min-h-8 shrink-0 rounded-compact px-2 text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              type="button"
              aria-expanded={showAllLogs}
              onClick={() => setShowAllLogs(!showAllLogs)}
            >
              {showAllLogs
                ? t("activity.less")
                : t("activity.more", { count: Math.min(20, items.length) })}
            </button>
          ) : null}
        </div>
        <div
          aria-hidden={!expanded}
          inert={!expanded}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
            expanded
              ? "mt-2 grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="overflow-hidden">{expanded ? body : null}</div>
        </div>
      </section>
    );
  }

  return (
    <section className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 px-1">
        <h2 className="text-base font-semibold">{t("activity.title")}</h2>
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="text-xs text-muted-foreground">
            {t("activity.description")}
          </span>
          {items.length > 3 && (
            <button
              className="min-h-8 rounded-compact text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              type="button"
              aria-expanded={showAllLogs}
              onClick={() => setShowAllLogs(!showAllLogs)}
            >
              {showAllLogs
                ? t("activity.less")
                : t("activity.more", {
                    count: Math.min(20, items.length),
                  })}
            </button>
          )}
        </div>
      </div>
      {body}
    </section>
  );
}

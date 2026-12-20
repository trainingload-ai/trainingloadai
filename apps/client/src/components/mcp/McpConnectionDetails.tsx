"use client";

import { useTranslations } from "next-intl";
import type { ConnectionActivity } from "@/api/mcp-tokens";

export function McpConnectionDetails({
  connection,
  formatDate,
}: {
  connection?: ConnectionActivity;
  formatDate: (iso: string) => string;
}) {
  const t = useTranslations("McpHub.connection");
  const { lastRead, lastFailure } = connection ?? {};
  return (
    <div className="col-span-full mt-1 min-w-0 space-y-1 [overflow-wrap:anywhere] text-xs leading-5 text-muted-foreground">
      <div className="flex flex-wrap gap-x-3 tabular-nums">
        <span>{t("unknown")}</span>
        {connection && (
          <>
            <span>
              {lastRead
                ? t("read", {
                    at: formatDate(lastRead.at),
                    tool: lastRead.toolName,
                  })
                : t("noRead")}
            </span>
            <span>
              {lastFailure
                ? t("failure", {
                    at: formatDate(lastFailure.at),
                    tool: lastFailure.toolName,
                    code: lastFailure.errorCode ?? "",
                  })
                : t("noFailure")}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

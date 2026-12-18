"use client";

import { MCP_ENDPOINT_URL } from "@/lib/mcp-landing";
import { McpCopyAction } from "./McpCopyAction";
import styles from "./mcp-landing.module.css";

export type McpEndpointBarCopy = {
  label: string;
  copyUrl: string;
  copied: string;
  copyFailed: string;
  caption: string;
};

export function McpEndpointCopyBar({ copy }: { copy: McpEndpointBarCopy }) {
  return (
    <div className={`${styles.bentoSurface} p-3 sm:p-3.5`}>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5 px-1">
          <span
            className="size-2 shrink-0 rounded-full bg-brand"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {copy.label}
            </div>
            <code
              data-testid="mcp-endpoint-url"
              className="block truncate font-mono text-sm font-semibold text-foreground sm:text-[15px]"
            >
              {MCP_ENDPOINT_URL}
            </code>
          </div>
        </div>
        <McpCopyAction
          value={MCP_ENDPOINT_URL}
          copyLabel={copy.copyUrl}
          copiedLabel={copy.copied}
          failedLabel={copy.copyFailed}
          variant="primary"
          className="w-full sm:w-auto"
          testId="mcp-endpoint-copy-button"
        />
      </div>
      <p className="mt-2.5 px-1 text-xs leading-5 text-muted-foreground">
        {copy.caption}
      </p>
    </div>
  );
}

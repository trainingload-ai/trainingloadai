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
    <div data-testid="mcp-endpoint-bar" className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {copy.label}
      </div>

      <div
        className={`${styles.endpointRow} mt-2 flex flex-col gap-2 p-2 sm:flex-row sm:items-center sm:justify-between sm:gap-2.5 sm:pl-3.5`}
      >
        <code
          data-testid="mcp-endpoint-url"
          className="block min-w-0 truncate px-1.5 py-0.5 font-mono text-sm font-semibold text-foreground sm:px-0 sm:text-[15px]"
        >
          {MCP_ENDPOINT_URL}
        </code>
        <McpCopyAction
          value={MCP_ENDPOINT_URL}
          copyLabel={copy.copyUrl}
          copiedLabel={copy.copied}
          failedLabel={copy.copyFailed}
          variant="primary"
          className="w-full shrink-0 sm:w-auto"
          testId="mcp-endpoint-copy-button"
        />
      </div>

      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        {copy.caption}
      </p>
    </div>
  );
}

"use client";

import {
  MCP_PROMPT_CARDS,
  type McpOptInScope,
  type McpPromptCardId,
} from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
import { McpCopyAction } from "./McpCopyAction";
import styles from "./mcp-landing.module.css";

export type McpPromptItemCopy = {
  title: string;
  prompt: string;
};

export type McpPromptLibraryCopy = {
  copyPrompt: string;
  copied: string;
  copyFailed: string;
  optInScopeLabels: Record<McpOptInScope, string>;
  toolsPrefix: string;
  items: Record<McpPromptCardId, McpPromptItemCopy>;
};

export function McpPromptLibrary({ copy }: { copy: McpPromptLibraryCopy }) {
  return (
    <div
      className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
      data-testid="mcp-prompt-library"
    >
      {MCP_PROMPT_CARDS.map((card) => {
        const item = copy.items[card.id];
        return (
          <article
            key={card.id}
            className={cn(
              styles.bentoSurface,
              "flex flex-col justify-between gap-4 p-5",
            )}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold leading-snug text-foreground">
                  {item.title}
                </h3>
                {card.optInScope ? (
                  <span className="inline-flex items-center gap-1.5 rounded-badge bg-brand-soft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-text">
                    <span
                      className="size-1.5 rounded-full bg-brand"
                      aria-hidden="true"
                    />
                    {copy.optInScopeLabels[card.optInScope]}
                  </span>
                ) : null}
              </div>

              <p
                className={cn(
                  styles.bentoInner,
                  "p-3.5 text-sm leading-6 text-foreground",
                )}
              >
                {item.prompt}
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <McpCopyAction
                  value={item.prompt}
                  copyLabel={copy.copyPrompt}
                  copiedLabel={copy.copied}
                  failedLabel={copy.copyFailed}
                  testId={`mcp-copy-prompt-${card.id}`}
                />
              </div>

              <div
                className={cn(
                  styles.dividerTop,
                  "pt-2.5 font-mono text-[11px] leading-5 text-muted-foreground",
                )}
              >
                <span className="sr-only">{copy.toolsPrefix} </span>
                {card.tools.join(" · ")}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Terminal } from "lucide-react";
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
  const baseId = useId();
  const [activeId, setActiveId] = useState<McpPromptCardId>(
    MCP_PROMPT_CARDS[0].id,
  );

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % MCP_PROMPT_CARDS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (index - 1 + MCP_PROMPT_CARDS.length) % MCP_PROMPT_CARDS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = MCP_PROMPT_CARDS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      const nextId = MCP_PROMPT_CARDS[nextIndex].id;
      setActiveId(nextId);
      document.getElementById(`${baseId}-prompt-tab-${nextId}`)?.focus();
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="mcp-prompt-library">
      {/* Interactive Scenario Pill Switcher (replaces 6 static text cards) */}
      <div
        role="tablist"
        aria-label={copy.toolsPrefix}
        className="flex flex-wrap items-center justify-center gap-2"
      >
        {MCP_PROMPT_CARDS.map((card, index) => {
          const item = copy.items[card.id];
          const isSelected = card.id === activeId;
          return (
            <button
              key={card.id}
              id={`${baseId}-prompt-tab-${card.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-prompt-panel-${card.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveId(card.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              data-testid={`mcp-prompt-tab-${card.id}`}
              className={cn(
                "min-h-9 rounded-badge px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-[13px]",
                isSelected
                  ? "bg-foreground text-background"
                  : "bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              {item.title}
            </button>
          );
        })}
      </div>

      {/* Single Active Prompt Preview Card (inactive panels stay in SSR DOM via hidden for SEO & tests) */}
      {MCP_PROMPT_CARDS.map((card) => {
        const item = copy.items[card.id];
        const isActive = card.id === activeId;
        return (
          <article
            key={card.id}
            id={`${baseId}-prompt-panel-${card.id}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-prompt-tab-${card.id}`}
            hidden={!isActive}
            className={cn(
              styles.bentoSurface,
              "flex flex-col justify-between gap-6 p-6 sm:p-8",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Terminal
                  className="size-4 shrink-0 text-brand-text"
                  aria-hidden="true"
                />
                <h3 className="font-display text-base font-bold text-foreground sm:text-lg">
                  {item.title}
                </h3>
                {card.optInScope ? (
                  <span
                    translate="no"
                    className="rounded-badge bg-background px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground dark:bg-card"
                  >
                    {copy.optInScopeLabels[card.optInScope]}
                  </span>
                ) : null}
              </div>

              <McpCopyAction
                value={item.prompt}
                copyLabel={copy.copyPrompt}
                copiedLabel={copy.copied}
                failedLabel={copy.copyFailed}
                variant="primary"
                className="shrink-0"
                testId={`mcp-copy-prompt-${card.id}`}
              />
            </div>

            <p className="border-l-2 border-brand pl-4 text-sm leading-[1.75] text-pretty text-foreground sm:text-base">
              {item.prompt}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <span className="sr-only">{copy.toolsPrefix} </span>
              {card.tools.map((tool) => (
                <code
                  key={tool}
                  translate="no"
                  className="rounded-control bg-background px-2.5 py-1 font-mono text-[11px] font-medium text-muted-foreground dark:bg-card"
                >
                  {tool}
                </code>
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}

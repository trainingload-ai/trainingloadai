"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { McpTelemetry, type McpTelemetryLabels } from "./McpTelemetry";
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

export function McpPromptLibrary({
  copy,
  lang,
  labels,
}: {
  copy: McpPromptLibraryCopy;
  lang: string;
  labels: McpTelemetryLabels;
}) {
  const baseId = useId();
  const [activeId, setActiveId] = useState<McpPromptCardId>(
    MCP_PROMPT_CARDS[0].id,
  );

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % MCP_PROMPT_CARDS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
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
    <div
      className={cn(styles.bentoSurface, styles.library)}
      data-testid="mcp-prompt-library"
    >
      <div
        role="tablist"
        aria-labelledby="mcp-prompts-heading"
        aria-orientation="vertical"
        className={styles.promptList}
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
              className={styles.tabButton}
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
            className={styles.promptPanel}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className={cn(styles.cardTitle, "min-w-0")}>{item.title}</h3>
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

            <p className="mt-4 text-base leading-[1.68] text-pretty">
              {item.prompt}
            </p>
            <div className="mt-auto pt-[22px]">
              <div className="border-t border-divider pt-5">
                <McpTelemetry id={card.id} lang={lang} labels={labels} />
                <p className={styles.tools}>
                  <span className="sr-only">{copy.toolsPrefix} </span>
                  <span translate="no">{card.tools.join(" · ")}</span>
                  {card.optInScope && (
                    <> · {copy.optInScopeLabels[card.optInScope]}</>
                  )}
                </p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, CheckCircle2, RotateCcw, ShieldCheck } from "lucide-react";
import {
  MCP_CLIENT_DEMO_SCENARIOS,
  MCP_CLIENT_WATCH_PUSH_ICONS,
  type McpClientDemoScenarioId,
} from "@/lib/mcp-client-pages";
import type { McpDiagramClientId } from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
import {
  McpClientBrandBadge,
  McpClientBrandGlyph,
  McpSourceBrandIcon,
} from "./McpBrandIcons";
import styles from "./mcp-client-page.module.css";

export type McpClientDemoScenarioCopy = {
  id: McpClientDemoScenarioId;
  tabLabel: string;
  userPrompt: string;
  metrics?: readonly { label: string; value: string }[];
  draftTitle?: string;
  draftDetail?: string;
  confirmedDetail?: string;
  answer: string;
};

export type McpClientLiveDemoCopy = {
  title: string;
  clientShortName: string;
  sessionBadge: string;
  tabsAriaLabel: string;
  youLabel: string;
  assistantMeta: string;
  draftBadge: string;
  confirmButton: string;
  confirmedBadge: string;
  resetButton: string;
  watchLabel: string;
  toolsLabel: string;
  catalogFooter: string;
  scenarios: readonly [
    McpClientDemoScenarioCopy,
    McpClientDemoScenarioCopy,
    McpClientDemoScenarioCopy,
    McpClientDemoScenarioCopy,
  ];
};

export function McpClientLiveDemo({
  clientIconId,
  copy,
}: {
  clientIconId: Extract<McpDiagramClientId, "claude" | "codex" | "gemini">;
  copy: McpClientLiveDemoCopy;
}) {
  const baseId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const scenario = copy.scenarios[activeIndex] ?? copy.scenarios[0];
  const scenarioConfig =
    MCP_CLIENT_DEMO_SCENARIOS[activeIndex] ?? MCP_CLIENT_DEMO_SCENARIOS[0];

  const displayedTools =
    scenarioConfig.id === "confirmWatch" &&
    isConfirmed &&
    scenarioConfig.confirmTools
      ? [...scenarioConfig.tools, ...scenarioConfig.confirmTools]
      : scenarioConfig.tools;

  function selectScenario(nextIndex: number, focus = false) {
    setActiveIndex(nextIndex);
    setIsConfirmed(false);
    const node = tabRefs.current[nextIndex];
    node?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus) {
      node?.focus();
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const count = copy.scenarios.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectScenario(nextIndex, true);
    }
  }

  return (
    <div
      data-testid="mcp-client-live-demo"
      data-demo-scenario={scenario.id}
      className={cn(styles.bentoSurface, "min-w-0 p-6 sm:p-8")}
    >
      {/* Editorial Header + Single-Row Accessible Outcome Switcher */}
      <div className="flex flex-col gap-4 border-b border-divider pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <McpClientBrandBadge id={clientIconId} className="size-8 shrink-0" />
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold tracking-tight text-foreground sm:text-[15px]">
              {copy.title}
            </div>
            <div className="text-xs text-muted-foreground">
              {copy.sessionBadge}
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label={copy.tabsAriaLabel}
          className={styles.demoTabList}
        >
          {copy.scenarios.map((item, index) => {
            const selected = index === activeIndex;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                id={`${baseId}-demo-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectScenario(index)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                data-testid={`mcp-live-demo-tab-${item.id}`}
                className={styles.modeTabButton}
              >
                <span>{item.tabLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Editorial Conversation & Athlete Outcome Preview (Single-Layer, Zero Nested Sub-Boxes) */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-demo-tab-${scenario.id}`}
        className="mt-6 space-y-6"
      >
        {/* Athlete prompt */}
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {copy.youLabel}
          </div>
          <p className="mt-2 font-display text-base font-semibold leading-snug tracking-tight text-pretty text-foreground sm:text-lg">
            “{scenario.userPrompt}”
          </p>
        </div>

        {/* Grounded AI Coach Response */}
        <div className="space-y-5 border-t border-divider pt-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <McpClientBrandGlyph
              id={clientIconId}
              className="size-4 shrink-0"
            />
            <span className="font-semibold text-foreground">
              {copy.clientShortName}
            </span>
            <span aria-hidden="true">·</span>
            <span>{copy.assistantMeta}</span>
          </div>

          <p
            data-testid="mcp-live-demo-answer"
            className="max-w-[70ch] text-sm leading-relaxed text-pretty text-foreground sm:text-[15px] sm:leading-7"
          >
            {scenario.answer}
          </p>

          {/* Scenarios 1–3: Clean Frameless Hairline Metric Strip (0 nested dark boxes) */}
          {scenario.metrics && scenario.metrics.length > 0 ? (
            <div
              className={cn(
                "grid grid-cols-2 gap-x-4 gap-y-4 border-y border-divider py-4 sm:gap-x-0 sm:divide-x sm:divide-divider",
                scenario.metrics.length === 4
                  ? "sm:grid-cols-4"
                  : "sm:grid-cols-3",
              )}
            >
              {scenario.metrics.map((metric, idx) => (
                <div
                  key={metric.label}
                  className={cn(idx > 0 && "sm:pl-5", "pr-4")}
                >
                  <div className="font-mono text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {metric.label}
                  </div>
                  <div className="mt-1 font-display text-lg font-bold tracking-tight text-foreground tabular-nums sm:text-xl">
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Scenario 4: Clean Frameless Confirmable Change Row */}
          {scenario.id === "confirmWatch" && scenario.draftTitle ? (
            <div
              data-testid="mcp-confirmable-change-card"
              data-confirmed={isConfirmed ? "true" : "false"}
              className="border-y border-divider py-5"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-brand-text">
                    {isConfirmed ? (
                      <CheckCircle2
                        className="size-4 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <ShieldCheck
                        className="size-4 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isConfirmed ? copy.confirmedBadge : copy.draftBadge}
                    </span>
                  </div>
                  <div className="font-display text-base font-bold tracking-tight text-foreground">
                    {scenario.draftTitle}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
                    {isConfirmed
                      ? scenario.confirmedDetail
                      : scenario.draftDetail}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      {MCP_CLIENT_WATCH_PUSH_ICONS.map((iconId) => (
                        <McpSourceBrandIcon
                          key={iconId}
                          id={iconId}
                          className="size-5"
                        />
                      ))}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {copy.watchLabel}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {!isConfirmed ? (
                    <button
                      type="button"
                      onClick={() => setIsConfirmed(true)}
                      data-testid="mcp-confirm-write-button"
                      className={cn(styles.primaryButton, "w-full sm:w-auto")}
                    >
                      <Check className="size-4 shrink-0" aria-hidden="true" />
                      <span>{copy.confirmButton}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsConfirmed(false)}
                      data-testid="mcp-reset-confirm-button"
                      className={cn(styles.secondaryButton, "w-full sm:w-auto")}
                    >
                      <RotateCcw
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{copy.resetButton}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Quiet Verified Tool Chain Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11.5px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono">
            <span>{copy.toolsLabel}:</span>
            {displayedTools.map((toolName, idx) => (
              <span key={toolName} translate="no" className="text-foreground">
                {toolName}
                {idx < displayedTools.length - 1 ? " ·" : ""}
              </span>
            ))}
          </div>
          <span className="font-mono text-[11px] tabular-nums">
            {copy.catalogFooter}
          </span>
        </div>
      </div>
    </div>
  );
}

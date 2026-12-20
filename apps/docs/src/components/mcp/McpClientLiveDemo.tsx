"use client";

import { useId, useState } from "react";
import { Check, CheckCircle2, RotateCcw, ShieldCheck, Watch } from "lucide-react";
import { ProductBrowserChrome } from "@/components/ProductBrowserChrome";
import {
  MCP_CLIENT_DEMO_SCENARIOS,
  type McpClientDemoScenarioId,
} from "@/lib/mcp-client-pages";
import type { McpDiagramClientId } from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
import { McpClientBrandGlyph } from "./McpBrandIcons";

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
  windowTitle: string;
  liveLabel: string;
  tabsAriaLabel: string;
  catalogFooter: string;
  draftBadge: string;
  confirmButton: string;
  confirmedBadge: string;
  resetButton: string;
  scenarios: readonly [
    McpClientDemoScenarioCopy,
    McpClientDemoScenarioCopy,
    McpClientDemoScenarioCopy,
  ];
};

export function McpClientLiveDemo({
  clientIconId,
  copy,
  docsHref,
}: {
  clientIconId: Extract<McpDiagramClientId, "claude" | "codex" | "gemini">;
  copy: McpClientLiveDemoCopy;
  docsHref: string;
}) {
  const baseId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isConfirmed, setIsConfirmed] = useState(false);

  const scenario = copy.scenarios[activeIndex] ?? copy.scenarios[0];
  const scenarioConfig =
    MCP_CLIENT_DEMO_SCENARIOS[activeIndex] ?? MCP_CLIENT_DEMO_SCENARIOS[0];

  const displayedTools =
    scenarioConfig.id === "confirmEdit" && isConfirmed && scenarioConfig.confirmTools
      ? [...scenarioConfig.tools, ...scenarioConfig.confirmTools]
      : scenarioConfig.tools;

  function handleSelectScenario(index: number) {
    setActiveIndex(index);
    setIsConfirmed(false);
  }

  return (
    <div
      data-testid="mcp-client-live-demo"
      data-demo-scenario={scenario.id}
      className="min-w-0 overflow-hidden rounded-card bg-neutral-950 text-white shadow-2xl shadow-black/30"
    >
      <ProductBrowserChrome
        address={copy.windowTitle}
        addressHref={docsHref}
        addressAriaLabel={copy.windowTitle}
        variant="dark"
        right={
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-neutral-300">
            <McpClientBrandGlyph id={clientIconId} className="size-3.5" />
            <span className="hidden sm:inline">{copy.liveLabel}</span>
          </span>
        }
      />

      {/* Interactive 3-scenario switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.025] px-4 py-2.5 sm:px-5">
        <div
          role="tablist"
          aria-label={copy.tabsAriaLabel}
          className="inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-control bg-white/[0.06] p-0.5"
        >
          {copy.scenarios.map((item, index) => {
            const selected = index === activeIndex;
            return (
              <button
                key={item.id}
                id={`${baseId}-demo-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleSelectScenario(index)}
                data-testid={`mcp-live-demo-tab-${item.id}`}
                className={cn(
                  "min-h-7 rounded-[6px] px-2.5 py-1 font-mono text-[11px] font-semibold whitespace-nowrap transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
                  selected
                    ? "bg-white text-neutral-950"
                    : "text-neutral-300 hover:text-white",
                )}
              >
                {item.tabLabel}
              </button>
            );
          })}
        </div>

        <span className="font-mono text-[10.5px] text-neutral-400 tabular-nums">
          {String(activeIndex + 1).padStart(2, "0")} / 03
        </span>
      </div>

      {/* Live conversation & tool-call body */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-demo-tab-${scenario.id}`}
        className="space-y-4 p-4 sm:p-5"
      >
        {/* User prompt */}
        <div className="flex items-start gap-2.5 font-mono text-[13px] font-semibold leading-6 text-white">
          <span className="text-neutral-400" aria-hidden="true">
            ›
          </span>
          <span className="min-w-0 text-pretty">{scenario.userPrompt}</span>
        </div>

        {/* Verified MCP tool chain */}
        <div className="flex flex-wrap items-center gap-1.5">
          {displayedTools.map((toolName) => (
            <span
              key={toolName}
              translate="no"
              className="inline-flex items-center gap-1.5 rounded-control bg-white/[0.08] px-2.5 py-1 font-mono text-[11px] font-medium text-neutral-200"
            >
              <Check className="size-3 shrink-0 text-brand" aria-hidden="true" />
              <span>{toolName}</span>
            </span>
          ))}
        </div>

        {/* Scenario 1 & 3: Real metric strip */}
        {scenario.metrics && scenario.metrics.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {scenario.metrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-control bg-white/[0.05] px-3 py-2"
              >
                <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-neutral-400">
                  {metric.label}
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                  {metric.value}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {/* Scenario 2: Interactive Confirmable Change draft card */}
        {scenario.id === "confirmEdit" && scenario.draftTitle ? (
          <div
            data-testid="mcp-confirmable-change-card"
            data-confirmed={isConfirmed ? "true" : "false"}
            className="rounded-control bg-white/[0.06] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-neutral-200">
                {isConfirmed ? (
                  <CheckCircle2
                    className="size-3.5 shrink-0 text-brand"
                    aria-hidden="true"
                  />
                ) : (
                  <ShieldCheck
                    className="size-3.5 shrink-0 text-brand"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {isConfirmed ? copy.confirmedBadge : copy.draftBadge}
                </span>
              </span>

              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-neutral-400">
                <Watch className="size-3 shrink-0" aria-hidden="true" />
                <span>Garmin / COROS</span>
              </span>
            </div>

            <div className="mt-2 font-display text-sm font-bold text-white">
              {scenario.draftTitle}
            </div>
            <p className="mt-1 font-mono text-[11px] leading-5 text-neutral-300">
              {isConfirmed ? scenario.confirmedDetail : scenario.draftDetail}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!isConfirmed ? (
                <button
                  type="button"
                  onClick={() => setIsConfirmed(true)}
                  data-testid="mcp-confirm-write-button"
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-control bg-white px-3 py-1.5 text-xs font-semibold text-neutral-950 transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.confirmButton}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsConfirmed(false)}
                  data-testid="mcp-reset-confirm-button"
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-control bg-white/10 px-3 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.resetButton}</span>
                </button>
              )}
            </div>
          </div>
        ) : null}

        {/* Grounded AI answer */}
        <p
          data-testid="mcp-live-demo-answer"
          className="border-l-2 border-brand pl-3.5 text-xs leading-6 text-neutral-200 sm:text-[13px]"
        >
          {scenario.answer}
        </p>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-white/10 pt-2.5 font-mono text-[11px] text-neutral-400 tabular-nums">
          <span>{copy.catalogFooter}</span>
        </div>
      </div>
    </div>
  );
}

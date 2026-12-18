"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { MCP_HERO_FLOW_SOURCES } from "@/lib/mcp-landing";
import type { McpTerminalCopy } from "@/app/[lang]/(home)/_components/mcp-terminal-copy";
import styles from "./mcp-landing.module.css";

const PROMPT_DURATION_MS = 1000;
const TOOL_DURATION_MS = 750;
const ANSWER_DURATION_MS = 4200;

export type McpHeroDemoLabels = {
  scenarioTabsAriaLabel: string;
  scenarioLabels: readonly [string, string, string];
  verifiedReadOnlyLabel: string;
};

export function McpHeroDemo({
  copy,
  labels,
  className,
}: {
  copy: McpTerminalCopy;
  labels: McpHeroDemoLabels;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isInView, setIsInView] = useState(false);
  const [isDocumentVisible, setIsDocumentVisible] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [manualSelection, setManualSelection] = useState(false);
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [stage, setStage] = useState(() => copy.scenarios[0].calls.length + 1);

  const scenario = copy.scenarios[scenarioIndex] ?? copy.scenarios[0];
  const flowBadge =
    MCP_HERO_FLOW_SOURCES[scenarioIndex] ?? MCP_HERO_FLOW_SOURCES[0];
  const answerStage = scenario.calls.length + 1;
  const visualStage =
    prefersReducedMotion || manualSelection ? answerStage : stage;

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsInView(entry.isIntersecting),
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      setIsDocumentVisible(document.visibilityState === "visible");
    };
    handleVisibility();
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  useEffect(() => {
    if (!isInView || !isDocumentVisible || prefersReducedMotion || manualSelection) {
      return;
    }

    const duration =
      stage === 0
        ? PROMPT_DURATION_MS
        : stage >= answerStage
          ? ANSWER_DURATION_MS
          : TOOL_DURATION_MS;

    const timeout = window.setTimeout(() => {
      if (stage >= answerStage) {
        setStage(0);
        setScenarioIndex((current) => (current + 1) % copy.scenarios.length);
        return;
      }
      setStage((current) => current + 1);
    }, duration);

    return () => window.clearTimeout(timeout);
  }, [
    answerStage,
    copy.scenarios.length,
    isDocumentVisible,
    isInView,
    manualSelection,
    prefersReducedMotion,
    stage,
  ]);

  function handleSelectScenario(index: number) {
    setManualSelection(true);
    setScenarioIndex(index);
    setStage(copy.scenarios[index].calls.length + 1);
  }

  return (
    <div
      ref={containerRef}
      data-testid="mcp-hero-demo"
      data-mcp-scenario={scenarioIndex + 1}
      className={cn(styles.bentoSurface, "p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="inline-flex max-w-full min-w-0 items-center gap-2 rounded-control bg-card px-2.5 py-1 font-mono text-[11px] font-medium text-foreground shadow-xs">
          <span
            className="size-1.5 shrink-0 rounded-full bg-brand"
            aria-hidden="true"
          />
          <span className="truncate">{flowBadge}</span>
        </div>

        <div
          role="group"
          aria-label={labels.scenarioTabsAriaLabel}
          className={styles.subToggleGroup}
        >
          {copy.scenarios.map((_, index) => {
            const active = index === scenarioIndex;
            return (
              <button
                key={index}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectScenario(index)}
                data-testid={`mcp-demo-scenario-${index + 1}`}
                className={cn(styles.subToggleButton, "tabular-nums")}
              >
                {labels.scenarioLabels[index] ??
                  String(index + 1).padStart(2, "0")}
              </button>
            );
          })}
        </div>
      </div>

      <div className={cn(styles.bentoInner, "p-3.5 sm:p-4")}>
        <div className="flex items-start gap-2 text-sm font-semibold leading-5 text-foreground">
          <span
            className="font-mono text-muted-foreground"
            aria-hidden="true"
          >
            &gt;
          </span>
          <p className="min-w-0">{scenario.question}</p>
        </div>

        <div className="mt-3">
          {scenario.calls.map(([name, detail], index) => {
            const callStage = index + 1;
            const isVisible = visualStage >= callStage;
            const isComplete = visualStage > callStage;
            return (
              <div
                key={name}
                className={cn(
                  "grid gap-1 py-2 transition-opacity duration-300 sm:grid-cols-[minmax(0,12.5rem)_1fr] sm:items-center sm:gap-3",
                  index > 0 && styles.dividerTop,
                  isVisible ? "opacity-100" : "opacity-35",
                )}
              >
                <div className="flex min-w-0 items-center gap-2 font-mono text-xs font-semibold text-foreground">
                  <span className="grid size-4 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">
                    {isComplete ? (
                      <Check className="size-2.5" aria-hidden="true" />
                    ) : (
                      <LoaderCircle
                        className="size-2.5 animate-spin text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="truncate">{name}</span>
                </div>
                <div className="pl-6 text-xs leading-5 text-muted-foreground sm:pl-0">
                  {detail}
                </div>
              </div>
            );
          })}
        </div>

        <div
          className={cn(
            styles.bentoInset,
            "mt-3 p-3 text-xs leading-5.5 text-foreground transition-opacity duration-300 sm:text-[13px]",
            visualStage >= answerStage ? "opacity-100" : "opacity-40",
          )}
        >
          <p data-testid="mcp-demo-answer">{scenario.answer}</p>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <span
              className="size-1.5 rounded-full bg-brand"
              aria-hidden="true"
            />
            {copy.connectedLabel}
          </span>
          <span className="tabular-nums">{labels.verifiedReadOnlyLabel}</span>
        </div>
      </div>
    </div>
  );
}

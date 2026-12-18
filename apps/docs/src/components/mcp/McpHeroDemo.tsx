"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleDot, LoaderCircle } from "lucide-react";
import { ProductBrowserChrome } from "@/components/ProductBrowserChrome";
import { cn } from "@/lib/utils";
import {
  MCP_HERO_DEMO_TOOL_CHAINS,
  MCP_HERO_FLOW_SOURCES,
} from "@/lib/mcp-landing";
import styles from "./mcp-landing.module.css";

const PROMPT_DURATION_MS = 1050;
const TOOL_DURATION_MS = 820;
const ANSWER_DURATION_MS = 4000;

export type McpHeroDemoScenarioCopy = {
  label: string;
  question: string;
  callDetails: readonly [string, string, string];
  answer: string;
};

export type McpHeroDemoCopy = {
  demoLabel: string;
  connectedLabel: string;
  accessibleSummary: string;
  scenarioTabsAriaLabel: string;
  verifiedCatalogLabel: string;
  scenarios: readonly [
    McpHeroDemoScenarioCopy,
    McpHeroDemoScenarioCopy,
    McpHeroDemoScenarioCopy,
  ];
};

export function McpHeroDemo({
  copy,
  href,
  className,
}: {
  copy: McpHeroDemoCopy;
  href?: string;
  className?: string;
}) {
  const terminalRef = useRef<HTMLDivElement>(null);
  const [isInView, setIsInView] = useState(false);
  const [isDocumentVisible, setIsDocumentVisible] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [replayKey, setReplayKey] = useState(0);
  const [stage, setStage] = useState(0);

  const scenario = copy.scenarios[scenarioIndex] ?? copy.scenarios[0];
  const toolChain =
    MCP_HERO_DEMO_TOOL_CHAINS[scenarioIndex] ?? MCP_HERO_DEMO_TOOL_CHAINS[0];
  const flowBadge =
    MCP_HERO_FLOW_SOURCES[scenarioIndex] ?? MCP_HERO_FLOW_SOURCES[0];
  const answerStage = toolChain.length + 1;
  const visualStage = prefersReducedMotion ? answerStage : stage;

  useEffect(() => {
    const node = terminalRef.current;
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
    const handleMotionPreference = () => setPrefersReducedMotion(media.matches);
    handleMotionPreference();
    media.addEventListener("change", handleMotionPreference);
    return () => media.removeEventListener("change", handleMotionPreference);
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsDocumentVisible(document.visibilityState === "visible");
    };
    handleVisibilityChange();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!isInView || !isDocumentVisible || prefersReducedMotion) return;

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
    prefersReducedMotion,
    stage,
  ]);

  function handleSelectScenario(index: number) {
    setScenarioIndex(index);
    setReplayKey((k) => k + 1);
    setStage(prefersReducedMotion ? toolChain.length + 1 : 0);
  }

  return (
    <div ref={terminalRef} className={className}>
      <p className="sr-only">{copy.accessibleSummary}</p>
      <div
        data-mcp-scenario={scenarioIndex + 1}
        data-mcp-stage={visualStage}
        data-testid="mcp-hero-demo"
        className="overflow-hidden rounded-control border border-white/15 bg-neutral-950 text-white shadow-2xl shadow-black/40"
      >
        <ProductBrowserChrome
          address="trainingload.ai/mcp"
          addressHref={href}
          addressAriaLabel="TrainingLoad.ai MCP"
          variant="dark"
          right={
            <span className="flex items-center gap-1.5 font-mono text-[10px] text-emerald-400 sm:text-[11px]">
              <span className="hidden text-neutral-500 tabular-nums md:inline">
                {copy.demoLabel} {String(scenarioIndex + 1).padStart(2, "0")} /{" "}
                {String(copy.scenarios.length).padStart(2, "0")}
              </span>
              <CircleDot className="size-3 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{copy.connectedLabel}</span>
            </span>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2 sm:px-5">
          <div className="inline-flex max-w-full min-w-0 items-center gap-1.5 font-mono text-[11px] text-neutral-400">
            <span
              className="size-1.5 shrink-0 rounded-full bg-emerald-400"
              aria-hidden="true"
            />
            <span className="truncate">{flowBadge}</span>
          </div>

          <div
            role="group"
            aria-label={copy.scenarioTabsAriaLabel}
            className="inline-flex items-center gap-1 rounded-compact bg-white/[0.05] p-0.5"
          >
            {copy.scenarios.map((item, index) => {
              const active = index === scenarioIndex;
              return (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectScenario(index)}
                  data-testid={`mcp-demo-scenario-${index + 1}`}
                  className={cn(
                    "min-h-6 rounded-compact px-2 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400",
                    active
                      ? "bg-emerald-400/15 text-emerald-300"
                      : "text-neutral-400 hover:text-neutral-200",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          key={`${scenarioIndex}-${replayKey}`}
          className="p-4 font-mono sm:p-6"
        >
          <div className="flex min-h-6 gap-2.5 text-sm font-semibold leading-6 text-white">
            <span className="text-emerald-400" aria-hidden="true">
              ›
            </span>
            <span className={cn("min-w-0", styles.terminalTypedPrompt)}>
              {scenario.question}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "inline-block w-1.5 shrink-0 bg-emerald-400",
                styles.terminalCursor,
              )}
            />
          </div>

          <div className="mt-4 sm:mt-5">
            {toolChain.map((name, index) => {
              const callStage = index + 1;
              const isVisible = visualStage >= callStage;
              const isComplete = visualStage > callStage;
              const detail = scenario.callDetails[index] ?? "";
              return (
                <div
                  key={name}
                  className={cn(
                    "grid min-h-[3rem] gap-1 border-t border-white/10 py-2.5 sm:grid-cols-[13.5rem_1fr] sm:items-center sm:gap-4",
                    styles.terminalReveal,
                    isVisible && styles.terminalVisible,
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2 font-mono text-[13px] font-semibold text-emerald-300">
                    <span className="grid size-3.5 shrink-0 place-items-center">
                      <LoaderCircle
                        aria-hidden="true"
                        className={cn(
                          "size-3 text-emerald-400",
                          styles.terminalSpinner,
                          isComplete && "hidden",
                        )}
                      />
                      <Check
                        aria-hidden="true"
                        className={cn(
                          "size-3 text-emerald-400",
                          styles.terminalCompletedIcon,
                          !isComplete && "hidden",
                        )}
                      />
                    </span>
                    <span className="truncate">{name}</span>
                  </div>
                  <div className="pl-5.5 text-xs leading-5 text-neutral-400 sm:pl-0">
                    {detail}
                  </div>
                </div>
              );
            })}
          </div>

          <div
            data-testid="mcp-demo-answer"
            className={cn(
              "mt-4 min-h-[4.75rem] border-l-2 border-emerald-400 pl-3.5 text-xs leading-6 text-neutral-200 sm:mt-5 sm:pl-4 sm:text-[13px]",
              styles.terminalReveal,
              visualStage >= answerStage && styles.terminalVisible,
            )}
          >
            {scenario.answer}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-neutral-500">
            <span className="inline-flex items-center gap-1.5 text-emerald-400/90">
              <span
                className="size-1.5 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
              {copy.connectedLabel}
            </span>
            <span className="tabular-nums">{copy.verifiedCatalogLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

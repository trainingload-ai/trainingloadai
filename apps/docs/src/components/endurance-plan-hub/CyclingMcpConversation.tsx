"use client";

import { useEffect, useRef, useState } from "react";
import { CoachIcon } from "@/components/icons/client-icons";
import {
  CYCLING_WED_ACTUAL_BARS,
  CYCLING_WED_PLANNED_BARS,
} from "./cycling-coach-animation-data";
import type { CyclingMcpCopy } from "./cycling-mcp-data";
import styles from "./endurance-plan-hub.module.css";

function IntensityCompareBars({
  bars,
  variant,
}: {
  bars: readonly number[];
  variant: "planned" | "actual";
}) {
  // Shared 0..100 vertical scale across both strips so steady aerobic vs spiky group effort reads at a glance.
  const chartHeight = 30;
  const baselineY = 31;
  const barWidth = 10;
  const gap = 3;
  const totalWidth = bars.length * barWidth + (bars.length - 1) * gap;

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${baselineY + 1}`}
      preserveAspectRatio="xMinYMax meet"
      className={styles.mcpCompareSvg}
      data-variant={variant}
      aria-hidden="true"
    >
      <line
        x1={0}
        y1={baselineY}
        x2={totalWidth}
        y2={baselineY}
        className={styles.mcpCompareBaseline}
      />
      {bars.map((pct, i) => {
        const h = Math.max(4, Math.round((pct / 100) * chartHeight));
        const x = i * (barWidth + gap);
        const y = baselineY - h;
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={barWidth}
            height={h}
            rx={2}
            className={styles.mcpCompareBar}
            style={{ ["--bar-delay" as string]: `${i * 35}ms` }}
          />
        );
      })}
    </svg>
  );
}

/**
 * Quiet, two-sided cycling micro-conversation for the MCP left column:
 * - Right-aligned muted athlete prompt (distinct from the black/white primary CTA)
 * - Left-aligned Coach reply with product CoachIcon + shared-scale intensity comparison
 * - Subtle one-time bar reveal on scroll-in (fully readable in SSR, no-JS, and reduced motion)
 */
export function CyclingMcpConversation({ copy }: { copy: CyclingMcpCopy }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [revealState, setRevealState] = useState<"idle" | "ready" | "shown">(
    "idle",
  );

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const rect = node.getBoundingClientRect();
    // If already visible on mount, play immediately without flashing hidden first.
    if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) {
      setRevealState("shown");
      return;
    }

    setRevealState("ready");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setRevealState("shown");
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={rootRef}
      className={styles.mcpDialog}
      data-mcp-conversation="true"
      data-reveal={revealState}
    >
      {/* Right-aligned quiet athlete question */}
      <div className={styles.mcpPromptRow}>
        <p className={styles.mcpPromptBubble}>{copy.question}</p>
      </div>

      {/* Left-aligned advisory AI response + shared-scale Wednesday intensity comparison */}
      <div className={styles.mcpReplyRow}>
        <span className={styles.mcpReplyAvatar} aria-hidden="true">
          <CoachIcon className="size-4" />
        </span>

        <div className={styles.mcpReplyContent}>
          <p className={styles.mcpReplyText}>{copy.answer}</p>

          <div
            className={styles.mcpCompareStrip}
            role="img"
            aria-label={copy.compareAriaLabel}
            data-mcp-intensity-compare="true"
          >
            <div className={styles.mcpCompareCol} data-variant="planned">
              <IntensityCompareBars
                bars={CYCLING_WED_PLANNED_BARS}
                variant="planned"
              />
              <span className={styles.mcpCompareLabel}>
                <span
                  aria-hidden="true"
                  className={styles.mcpCompareDot}
                  data-variant="planned"
                />
                <span>{copy.plannedLabel}</span>
              </span>
            </div>

            <div className={styles.mcpCompareCol} data-variant="actual">
              <IntensityCompareBars
                bars={CYCLING_WED_ACTUAL_BARS}
                variant="actual"
              />
              <span className={styles.mcpCompareLabel} data-emphasis="true">
                <span
                  aria-hidden="true"
                  className={styles.mcpCompareDot}
                  data-variant="actual"
                />
                <span>{copy.actualLabel}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

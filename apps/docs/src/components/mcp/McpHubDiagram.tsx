"use client";

import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  MCP_DIAGRAM_CLIENTS,
  MCP_DIAGRAM_SOURCES,
  MCP_SELECT_CLIENT_EVENT,
  type McpClientId,
} from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
import { McpClientBrandBadge, McpSourceBrandIcon } from "./McpBrandIcons";
import styles from "./mcp-landing.module.css";

export type McpHubDiagramCopy = {
  ariaLabel: string;
  sourcesHeading: string;
  clientsHeading: string;
  hubTitle: string;
  hubSubtitle: string;
  fitFilesLabel: string;
  anyMcpLabel: string;
  capabilities: readonly [string, string, string, string, string];
};

// Fixed 8-row track: 8 × 44px pills + 7 × 10px gaps = 422px exact height.
// Each row's vertical center is y = i * 54 + 22, converging cleanly to center y = 211.
const TRACK_HEIGHT = 422;
const ROW_STEP = 54;
const ROW_OFFSET = 22;
const CENTER_Y = TRACK_HEIGHT / 2;
const SVG_WIDTH = 220;

function rowCenterY(index: number): number {
  return index * ROW_STEP + ROW_OFFSET;
}

function leftCurvePath(index: number): string {
  const y = rowCenterY(index);
  return `M 0 ${y} C 108 ${y}, 116 ${CENTER_Y}, ${SVG_WIDTH} ${CENTER_Y}`;
}

function rightCurvePath(index: number): string {
  const y = rowCenterY(index);
  return `M 0 ${CENTER_Y} C 104 ${CENTER_Y}, 112 ${y}, ${SVG_WIDTH} ${y}`;
}

function TrainingLoadBrandMark({ gradientId }: { gradientId: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className="size-11 sm:size-12"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="18"
          y1="16"
          x2="84"
          y2="84"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#00DDB0" />
          <stop offset="1" stopColor="#009689" />
        </linearGradient>
      </defs>
      <path
        d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z"
        fill={`url(#${gradientId})`}
      />
      <path
        d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z"
        fill={`url(#${gradientId})`}
      />
    </svg>
  );
}

export function McpHubDiagram({ copy }: { copy: McpHubDiagramCopy }) {
  const uid = useId();
  const [activeSource, setActiveSource] = useState<number | null>(null);
  const [activeClient, setActiveClient] = useState<number | null>(null);

  const hubHighlighted = activeSource !== null || activeClient !== null;
  const brandGradientId = `${uid}-tl-mark`;

  function handleSelectClient(clientId?: McpClientId) {
    if (typeof window === "undefined") return;
    if (clientId) {
      window.history.replaceState(null, "", `#client=${clientId}`);
      window.dispatchEvent(
        new CustomEvent(MCP_SELECT_CLIENT_EVENT, { detail: { clientId } }),
      );
    }
    const target = document.getElementById("connect-client");
    if (target) {
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    }
  }

  return (
    <div
      aria-label={copy.ariaLabel}
      data-testid="mcp-architecture-strip"
      className={styles.hubDiagramCanvas}
    >
      {/* Desktop (>= lg): Seamless transparent 5-column Hub-and-Spoke convergence */}
      <div className="hidden lg:block">
        <div className="mb-3.5 grid grid-cols-[208px_1fr_216px_1fr_208px] items-center">
          <div className="pl-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {copy.sourcesHeading}
          </div>
          <div />
          <div />
          <div />
          <div className="pr-1 text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {copy.clientsHeading}
          </div>
        </div>

        <div className="relative grid grid-cols-[208px_1fr_216px_1fr_208px] items-start">
          {/* Column 1: Left Data Sources Stack (exact 8 × 44px + 7 × 10px = 422px) */}
          <div
            className="flex flex-col gap-[10px]"
            data-testid="mcp-diagram-sources"
          >
            {MCP_DIAGRAM_SOURCES.map((source, index) => {
              const label = source.fixedLabel ?? copy.fitFilesLabel;
              const isActive = activeSource === index;
              return (
                <button
                  key={source.id}
                  type="button"
                  onMouseEnter={() => setActiveSource(index)}
                  onMouseLeave={() => setActiveSource(null)}
                  onFocus={() => setActiveSource(index)}
                  onBlur={() => setActiveSource(null)}
                  data-active={isActive ? "true" : undefined}
                  data-testid={`mcp-diagram-source-${source.id}`}
                  className={cn(
                    styles.hubNodePill,
                    "h-11 w-full justify-start pr-3.5 pl-2 text-left",
                  )}
                >
                  <McpSourceBrandIcon id={source.id} />
                  <span className="truncate text-[13px] font-medium">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Column 2: Left Cubic Bezier Convergence Bundle (extends 62px into center column to plug directly into squircle port) */}
          <div
            className="relative z-0 -mr-[62px] min-w-0"
            style={{ height: `${TRACK_HEIGHT}px` }}
            data-testid="mcp-diagram-left-svg"
            aria-hidden="true"
          >
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${TRACK_HEIGHT}`}
              preserveAspectRatio="none"
              className="block size-full overflow-visible"
            >
              {MCP_DIAGRAM_SOURCES.map((source, index) => {
                const d = leftCurvePath(index);
                const isActive = activeSource === index;
                return (
                  <g key={source.id}>
                    <path
                      d={d}
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                      className={cn(
                        styles.hubCurveBase,
                        isActive && styles.hubCurveActive,
                      )}
                    />
                    <path
                      d={d}
                      fill="none"
                      pathLength={100}
                      vectorEffect="non-scaling-stroke"
                      style={{ animationDelay: `${index * 0.42}s` }}
                      className={cn(
                        styles.hubCurvePulse,
                        isActive && styles.hubCurvePulseActive,
                      )}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Column 3: Central TrainingLoad.ai Hub Squircle + Rings + Capability Chips */}
          <div
            data-testid="mcp-architecture-hub"
            className="relative flex flex-col items-center"
          >
            {/* Soft ambient radial glow & concentric rings centered dead-on y = 211px */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{ top: `${CENTER_Y}px` }}
            >
              <div
                className={cn(
                  styles.hubAmbientAura,
                  hubHighlighted && styles.hubAmbientAuraActive,
                )}
              />
              <div className={styles.hubRingOuter} />
              <div className={styles.hubRingInner} />
            </div>

            {/* Layered Brand Squircle centered dead-on y = 211px */}
            <div
              className="relative z-10 flex items-center justify-center"
              style={{ marginTop: `${CENTER_Y - 46}px` }}
            >
              <span
                aria-hidden="true"
                className={cn(
                  styles.hubPortDot,
                  "-left-1.5",
                  activeSource !== null && styles.hubPortDotActive,
                )}
              />
              <div
                className={cn(
                  styles.hubSquircle,
                  hubHighlighted && styles.hubSquircleActive,
                )}
              >
                <TrainingLoadBrandMark gradientId={brandGradientId} />
              </div>
              <span
                aria-hidden="true"
                className={cn(
                  styles.hubPortDot,
                  "-right-1.5",
                  activeClient !== null && styles.hubPortDotActive,
                )}
              />
            </div>

            {/* Hub Title & 5 Compact Capability Chips below squircle */}
            <div className="relative z-10 mt-4 text-center">
              <div className="font-display text-sm font-bold tracking-tight text-foreground">
                {copy.hubTitle}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                {copy.capabilities.map((chip) => (
                  <span key={chip} className={styles.hubChip}>
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Column 4: Right Cubic Bezier Fan-Out Bundle (extends 62px into center column to plug directly into squircle port) */}
          <div
            className="relative z-0 -ml-[62px] min-w-0"
            style={{ height: `${TRACK_HEIGHT}px` }}
            data-testid="mcp-diagram-right-svg"
            aria-hidden="true"
          >
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${TRACK_HEIGHT}`}
              preserveAspectRatio="none"
              className="block size-full overflow-visible"
            >
              {MCP_DIAGRAM_CLIENTS.map((client, index) => {
                const d = rightCurvePath(index);
                const isActive = activeClient === index;
                return (
                  <g key={client.id}>
                    <path
                      d={d}
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                      className={cn(
                        styles.hubCurveBase,
                        isActive && styles.hubCurveActive,
                      )}
                    />
                    <path
                      d={d}
                      fill="none"
                      pathLength={100}
                      vectorEffect="non-scaling-stroke"
                      style={{ animationDelay: `${index * 0.42 + 0.25}s` }}
                      className={cn(
                        styles.hubCurvePulse,
                        isActive && styles.hubCurvePulseActive,
                      )}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Column 5: Right AI Clients Stack (clickable -> jumps to & activates tab in #connect-client) */}
          <div
            className="flex flex-col gap-[10px]"
            data-testid="mcp-diagram-clients"
          >
            {MCP_DIAGRAM_CLIENTS.map((client, index) => {
              const label = client.fixedLabel ?? copy.anyMcpLabel;
              const isActive = activeClient === index;
              return (
                <button
                  key={client.id}
                  type="button"
                  onMouseEnter={() => setActiveClient(index)}
                  onMouseLeave={() => setActiveClient(null)}
                  onFocus={() => setActiveClient(index)}
                  onBlur={() => setActiveClient(null)}
                  onClick={() => handleSelectClient(client.clientId)}
                  data-active={isActive ? "true" : undefined}
                  data-testid={`mcp-diagram-client-${client.id}`}
                  className={cn(
                    styles.hubNodePill,
                    styles.hubNodePillInteractive,
                    "group h-11 w-full justify-between pr-3 pl-2 text-left",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <McpClientBrandBadge id={client.id} />
                    <span className="truncate text-[13px] font-medium">
                      {label}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground opacity-45 transition-[transform,color,opacity] group-hover:translate-x-0.5 group-hover:text-foreground group-hover:opacity-100"
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile & Tablet (< lg): Transparent vertical convergence flow with 0px overflow */}
      <div className="lg:hidden">
        <div className="text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {copy.sourcesHeading}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MCP_DIAGRAM_SOURCES.map((source) => {
            const label = source.fixedLabel ?? copy.fitFilesLabel;
            return (
              <div
                key={source.id}
                className={cn(
                  styles.hubNodePill,
                  "h-10 justify-start pr-2.5 pl-1.5 text-left",
                )}
              >
                <McpSourceBrandIcon id={source.id} className="size-6" />
                <span className="truncate text-xs font-medium">{label}</span>
              </div>
            );
          })}
        </div>

        {/* Vertical converge SVG */}
        <div className="mx-auto my-1.5 h-10 w-52" aria-hidden="true">
          <svg viewBox="0 0 208 40" className="block size-full">
            {[24, 76, 132, 184].map((x, idx) => {
              const d = `M ${x} 0 C ${x} 22, 104 18, 104 40`;
              return (
                <g key={x}>
                  <path d={d} fill="none" className={styles.hubCurveBase} />
                  <path
                    d={d}
                    fill="none"
                    pathLength={100}
                    style={{ animationDelay: `${idx * 0.45}s` }}
                    className={styles.hubCurvePulse}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Center Hub */}
        <div className="relative flex flex-col items-center py-2 text-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 -translate-y-1/2"
          >
            <div className={styles.hubAmbientAura} />
            <div className={styles.hubRingInner} />
          </div>
          <div className={cn(styles.hubSquircle, "relative z-10")}>
            <TrainingLoadBrandMark gradientId={`${brandGradientId}-mobile`} />
          </div>
          <div className="relative z-10 mt-3 font-display text-sm font-bold text-foreground">
            {copy.hubTitle}
          </div>
          <p className="relative z-10 mt-0.5 text-xs text-muted-foreground">
            {copy.hubSubtitle}
          </p>
          <div className="relative z-10 mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            {copy.capabilities.map((chip) => (
              <span key={chip} className={styles.hubChip}>
                {chip}
              </span>
            ))}
          </div>
        </div>

        {/* Vertical fan-out SVG */}
        <div className="mx-auto my-1.5 h-10 w-52" aria-hidden="true">
          <svg viewBox="0 0 208 40" className="block size-full">
            {[24, 76, 132, 184].map((x, idx) => {
              const d = `M 104 0 C 104 22, ${x} 18, ${x} 40`;
              return (
                <g key={x}>
                  <path d={d} fill="none" className={styles.hubCurveBase} />
                  <path
                    d={d}
                    fill="none"
                    pathLength={100}
                    style={{ animationDelay: `${idx * 0.45 + 0.2}s` }}
                    className={styles.hubCurvePulse}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        <div className="text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {copy.clientsHeading}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MCP_DIAGRAM_CLIENTS.map((client) => {
            const label = client.fixedLabel ?? copy.anyMcpLabel;
            return (
              <button
                key={client.id}
                type="button"
                onClick={() => handleSelectClient(client.clientId)}
                data-testid={`mcp-diagram-mobile-client-${client.id}`}
                className={cn(
                  styles.hubNodePill,
                  styles.hubNodePillInteractive,
                  "h-10 justify-between pr-2 pl-1.5 text-left",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <McpClientBrandBadge id={client.id} className="size-6" />
                  <span className="truncate text-xs font-medium">{label}</span>
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3 shrink-0 text-muted-foreground"
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

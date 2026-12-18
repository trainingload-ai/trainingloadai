"use client";

import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  MCP_DIAGRAM_CLIENTS,
  MCP_DIAGRAM_SOURCES,
  MCP_SELECT_CLIENT_EVENT,
  type McpClientId,
  type McpDiagramClientId,
  type McpDiagramSourceId,
} from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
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

// Fixed 8-row track: 8 × 40px pills + 7 × 10px gaps = 390px exact height.
// Each row's vertical center is y = i * 50 + 20, converging to center y = 195.
const TRACK_HEIGHT = 390;
const ROW_STEP = 50;
const ROW_OFFSET = 20;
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

function SourceIcon({ id }: { id: McpDiagramSourceId }) {
  switch (id) {
    case "garmin":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path d="M10 3.2L17.2 15.8H2.8L10 3.2Z" fill="#007CC3" />
        </svg>
      );
    case "coros":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M14.8 6.4A6 6 0 1 0 14.8 13.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="15.2" cy="10" r="1.6" fill="#00DDB0" />
        </svg>
      );
    case "strava":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path d="M8.8 3L13 11.4H10.5L8.8 8L7.1 11.4H4.6L8.8 3Z" fill="#FC4C02" />
          <path
            d="M13 11.4L14.4 14.2L15.8 11.4H17.8L14.4 17.8L11 11.4H13Z"
            fill="#FC4C02"
            opacity="0.72"
          />
        </svg>
      );
    case "intervals":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <rect x="3" y="10.5" width="3" height="6.5" rx="1" fill="#00DDB0" />
          <rect x="8.5" y="6.5" width="3" height="10.5" rx="1" fill="#0EA5E9" />
          <rect x="14" y="3.5" width="3" height="13.5" rx="1" fill="#6366F1" />
        </svg>
      );
    case "appleHealth":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M10 16.4S4 12.6 4 7.9a3.4 3.4 0 0 1 6-2.2A3.4 3.4 0 0 1 16 7.9c0 4.7-6 8.5-6 8.5Z"
            fill="#F43F5E"
          />
        </svg>
      );
    case "polar":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <circle
            cx="10"
            cy="10"
            r="6.2"
            fill="none"
            stroke="#EF4444"
            strokeWidth="2.2"
          />
          <circle cx="10" cy="10" r="2.2" fill="#EF4444" />
        </svg>
      );
    case "suunto":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M10 2.8L16.8 10L10 17.2L3.2 10L10 2.8Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path d="M10 6.2L13.2 10L10 13.8L6.8 10L10 6.2Z" fill="currentColor" />
        </svg>
      );
    case "fitFiles":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M5 3.5h6.5L15 7v9.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M6.8 12.5h2l1.2-2.6 1.5 3.6 1.1-1.6h1.2"
            fill="none"
            stroke="#00DDB0"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

function ClientIcon({ id }: { id: McpDiagramClientId }) {
  switch (id) {
    case "gemini":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M10 2.2C10.9 6.6 13.4 9.1 17.8 10C13.4 10.9 10.9 13.4 10 17.8C9.1 13.4 6.6 10.9 2.2 10C6.6 9.1 9.1 6.6 10 2.2Z"
            fill="#4285F4"
          />
        </svg>
      );
    case "grok":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <circle
            cx="10"
            cy="10"
            r="5.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path
            d="M5.2 15.2L15.4 4.6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "codex":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <rect
            x="3"
            y="4"
            width="14"
            height="12"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M6.5 8.2L9 10.2L6.5 12.2M10.5 12.2H13.5"
            fill="none"
            stroke="#00DDB0"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "claude":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M10 2.8v14.4M2.8 10h14.4M4.9 4.9l10.2 10.2M15.1 4.9L4.9 15.1"
            stroke="#D97757"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "chatgpt":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <circle
            cx="10"
            cy="10"
            r="6"
            fill="none"
            stroke="#10A37F"
            strokeWidth="1.8"
          />
          <path
            d="M10 4v12M4.8 7l10.4 6M15.2 7L4.8 13"
            stroke="#10A37F"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case "dsh":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <path
            d="M4.2 6.8L10 3.5L15.8 6.8V13.2L10 16.5L4.2 13.2V6.8Z"
            fill="none"
            stroke="#4F6BFF"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="10" cy="10" r="2.2" fill="#4F6BFF" />
        </svg>
      );
    case "workbuddy":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <rect
            x="3.5"
            y="3.5"
            width="13"
            height="13"
            rx="3.5"
            fill="none"
            stroke="#06B6D4"
            strokeWidth="1.8"
          />
          <path
            d="M6.4 7.6L8 12.6L10 8.8L12 12.6L13.6 7.6"
            fill="none"
            stroke="#06B6D4"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "anyMcp":
      return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
          <circle cx="5.2" cy="10" r="2" fill="currentColor" />
          <circle cx="14.8" cy="5.5" r="2" fill="#00DDB0" />
          <circle cx="14.8" cy="14.5" r="2" fill="#00DDB0" />
          <path
            d="M7.1 9.2L13 6.3M7.1 10.8L13 13.7"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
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
      className={cn(styles.hubDiagramCanvas, "mt-6 lg:mt-8")}
    >
      {/* Desktop (>= lg): Exact 5-column horizontal Hub-and-Spoke convergence */}
      <div className="hidden lg:block">
        <div className="mb-3 grid grid-cols-[192px_1fr_216px_1fr_192px] items-center">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {copy.sourcesHeading}
          </div>
          <div />
          <div />
          <div />
          <div className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {copy.clientsHeading}
          </div>
        </div>

        <div className="relative grid grid-cols-[192px_1fr_216px_1fr_192px] items-start">
          {/* Column 1: Left Data Sources Stack (exact 8 × 40px + 7 × 10px = 390px) */}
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
                    "h-10 w-full justify-start px-3.5 text-left",
                  )}
                >
                  <SourceIcon id={source.id} />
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
            {/* Ambient radial glow & concentric rings centered at y = 195px */}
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

            {/* Layered Brand Squircle centered dead-on y = 195px */}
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
            <div className="relative z-10 mt-3.5 text-center">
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
                    "group h-10 w-full justify-between px-3.5 text-left",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <ClientIcon id={client.id} />
                    <span className="truncate text-[13px] font-medium">
                      {label}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground opacity-50 transition-all group-hover:translate-x-0.5 group-hover:text-foreground group-hover:opacity-100"
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile & Tablet (< lg): Clean vertical convergence flow with 0px overflow */}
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
                  "h-9 justify-start px-2.5 text-left",
                )}
              >
                <SourceIcon id={source.id} />
                <span className="truncate text-xs font-medium">{label}</span>
              </div>
            );
          })}
        </div>

        {/* Vertical converge SVG */}
        <div className="mx-auto my-1 h-10 w-52" aria-hidden="true">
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
        <div className="mx-auto my-1 h-10 w-52" aria-hidden="true">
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
                  "h-9 justify-between px-2.5 text-left",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ClientIcon id={client.id} />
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

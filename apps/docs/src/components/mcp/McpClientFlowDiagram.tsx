"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  MCP_DIAGRAM_CLIENTS,
  MCP_DIAGRAM_SOURCES,
  type McpDiagramClientId,
} from "@/lib/mcp-landing";
import { MCP_DIAGRAM_SUBPAGE_HREFS } from "@/lib/mcp-client-pages";
import { cn } from "@/lib/utils";
import { McpClientBrandBadge, McpSourceBrandIcon } from "./McpBrandIcons";
import styles from "./mcp-client-page.module.css";

export type McpClientFlowDiagramCopy = {
  ariaLabel: string;
  sourcesHeading: string;
  clientsHeading: string;
  centerTitle: string;
  centerSubtitle: string;
  fitFilesLabel: string;
  anyMcpLabel: string;
  currentTag: string;
  capabilities: readonly [string, string, string, string];
};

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

function clientHref(id: McpDiagramClientId, clientId?: string): string {
  const subpage = MCP_DIAGRAM_SUBPAGE_HREFS[id];
  if (subpage) return subpage;
  return clientId ? `/features/mcp#client=${clientId}` : "/features/mcp#connect-client";
}

export function McpClientFlowDiagram({
  currentClientId,
  copy,
}: {
  currentClientId: Extract<McpDiagramClientId, "claude" | "codex" | "gemini">;
  copy: McpClientFlowDiagramCopy;
}) {
  const [hoveredSource, setHoveredSource] = useState<number | null>(null);
  const [hoveredClient, setHoveredClient] = useState<number | null>(null);

  const currentClientIndex = MCP_DIAGRAM_CLIENTS.findIndex(
    (client) => client.id === currentClientId,
  );
  const activeClientIndex = hoveredClient ?? currentClientIndex;

  return (
    <div
      aria-label={copy.ariaLabel}
      data-testid="mcp-client-flow-diagram"
      className={styles.flowCanvas}
    >
      {/* Desktop (>= lg): Seamless transparent 5-column Bezier flow */}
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
          {/* Column 1: Data Sources */}
          <div className="flex flex-col gap-[10px]">
            {MCP_DIAGRAM_SOURCES.map((source, index) => {
              const label = source.fixedLabel ?? copy.fitFilesLabel;
              const isActive = hoveredSource === index;
              return (
                <div
                  key={source.id}
                  onMouseEnter={() => setHoveredSource(index)}
                  onMouseLeave={() => setHoveredSource(null)}
                  data-active={isActive ? "true" : undefined}
                  className={cn(
                    styles.flowNodePill,
                    "h-11 w-full justify-start pr-3.5 pl-2 text-left",
                  )}
                >
                  <McpSourceBrandIcon id={source.id} />
                  <span className="truncate text-[13px] font-medium">
                    {label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Column 2: Left Bezier Convergence */}
          <div
            className="relative z-0 -mr-[62px] min-w-0"
            style={{ height: `${TRACK_HEIGHT}px` }}
            aria-hidden="true"
          >
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${TRACK_HEIGHT}`}
              preserveAspectRatio="none"
              className="block size-full overflow-visible"
            >
              {MCP_DIAGRAM_SOURCES.map((source, index) => {
                const d = leftCurvePath(index);
                const isActive = hoveredSource === index;
                return (
                  <g key={source.id}>
                    <path
                      d={d}
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                      className={cn(
                        styles.flowCurveBase,
                        isActive && styles.flowCurveActive,
                      )}
                    />
                    <path
                      d={d}
                      fill="none"
                      pathLength={100}
                      vectorEffect="non-scaling-stroke"
                      style={{ animationDelay: `${index * 0.42}s` }}
                      className={cn(
                        styles.flowCurvePulse,
                        isActive && styles.flowCurvePulseActive,
                      )}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Column 3: Central TrainingLoad.ai Node */}
          <div className="relative flex flex-col items-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{ top: `${CENTER_Y}px` }}
            >
              <div className={styles.flowAmbientAura} />
            </div>

            <div
              className="relative z-10 flex items-center justify-center"
              style={{ marginTop: `${CENTER_Y - 46}px` }}
            >
              <span
                aria-hidden="true"
                className={cn(styles.flowPortDot, "-left-1.5")}
              />
              <div className={styles.flowSquircle}>
                <Image
                  src="/LOGO.png"
                  alt=""
                  aria-hidden="true"
                  width={80}
                  height={80}
                  className="size-full rounded-[16px] object-cover"
                />
              </div>
              <span
                aria-hidden="true"
                className={cn(styles.flowPortDot, "-right-1.5")}
              />
            </div>

            <div className="relative z-10 mt-4 text-center">
              <div className="font-display text-sm font-bold tracking-tight text-foreground">
                {copy.centerTitle}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                {copy.capabilities.map((chip) => (
                  <span key={chip} className={styles.flowChip}>
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Column 4: Right Bezier Fan-Out */}
          <div
            className="relative z-0 -ml-[62px] min-w-0"
            style={{ height: `${TRACK_HEIGHT}px` }}
            aria-hidden="true"
          >
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${TRACK_HEIGHT}`}
              preserveAspectRatio="none"
              className="block size-full overflow-visible"
            >
              {MCP_DIAGRAM_CLIENTS.map((client, index) => {
                const d = rightCurvePath(index);
                const isActive = activeClientIndex === index;
                return (
                  <g key={client.id}>
                    <path
                      d={d}
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                      className={cn(
                        styles.flowCurveBase,
                        isActive && styles.flowCurveActive,
                      )}
                    />
                    <path
                      d={d}
                      fill="none"
                      pathLength={100}
                      vectorEffect="non-scaling-stroke"
                      style={{ animationDelay: `${index * 0.42 + 0.25}s` }}
                      className={cn(
                        styles.flowCurvePulse,
                        isActive && styles.flowCurvePulseActive,
                      )}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Column 5: AI Clients (current highlighted; siblings link directly to /features/mcp/<client>) */}
          <div className="flex flex-col gap-[10px]">
            {MCP_DIAGRAM_CLIENTS.map((client, index) => {
              const label = client.fixedLabel ?? copy.anyMcpLabel;
              const isCurrent = client.id === currentClientId;
              const isActive = activeClientIndex === index;
              const href = clientHref(client.id, client.clientId);
              return (
                <Link
                  key={client.id}
                  href={href}
                  onMouseEnter={() => setHoveredClient(index)}
                  onMouseLeave={() => setHoveredClient(null)}
                  onFocus={() => setHoveredClient(index)}
                  onBlur={() => setHoveredClient(null)}
                  data-current={isCurrent ? "true" : undefined}
                  data-active={isActive ? "true" : undefined}
                  data-testid={`mcp-flow-client-${client.id}`}
                  className={cn(
                    styles.flowNodePill,
                    "group h-11 w-full justify-between pr-3 pl-2 text-left",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <McpClientBrandBadge id={client.id} />
                    <span className="truncate text-[13px] font-medium">
                      {label}
                    </span>
                  </span>
                  {isCurrent ? (
                    <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-brand-text">
                      {copy.currentTag}
                    </span>
                  ) : (
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground opacity-45 transition-[transform,color,opacity] group-hover:translate-x-0.5 group-hover:text-foreground group-hover:opacity-100"
                    />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile & Tablet (< lg): Clean transparent vertical flow with 0px overflow */}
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
                  styles.flowNodePill,
                  "h-10 justify-start pr-2.5 pl-1.5 text-left",
                )}
              >
                <McpSourceBrandIcon id={source.id} className="size-6" />
                <span className="truncate text-xs font-medium">{label}</span>
              </div>
            );
          })}
        </div>

        <div className="mx-auto my-2 h-9 w-52" aria-hidden="true">
          <svg viewBox="0 0 208 36" className="block size-full">
            {[24, 76, 132, 184].map((x, idx) => {
              const d = `M ${x} 0 C ${x} 20, 104 16, 104 36`;
              return (
                <g key={x}>
                  <path d={d} fill="none" className={styles.flowCurveBase} />
                  <path
                    d={d}
                    fill="none"
                    pathLength={100}
                    style={{ animationDelay: `${idx * 0.45}s` }}
                    className={styles.flowCurvePulse}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        <div className="relative flex flex-col items-center py-2 text-center">
          <div className={cn(styles.flowSquircle, "relative z-10")}>
            <Image
              src="/LOGO.png"
              alt=""
              aria-hidden="true"
              width={80}
              height={80}
              className="size-full rounded-[16px] object-cover"
            />
          </div>
          <div className="relative z-10 mt-3 font-display text-sm font-bold text-foreground">
            {copy.centerTitle}
          </div>
          <p className="relative z-10 mt-0.5 text-xs text-muted-foreground">
            {copy.centerSubtitle}
          </p>
          <div className="relative z-10 mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            {copy.capabilities.map((chip) => (
              <span key={chip} className={styles.flowChip}>
                {chip}
              </span>
            ))}
          </div>
        </div>

        <div className="mx-auto my-2 h-9 w-52" aria-hidden="true">
          <svg viewBox="0 0 208 36" className="block size-full">
            {[24, 76, 132, 184].map((x, idx) => {
              const d = `M 104 0 C 104 20, ${x} 16, ${x} 36`;
              return (
                <g key={x}>
                  <path d={d} fill="none" className={styles.flowCurveBase} />
                  <path
                    d={d}
                    fill="none"
                    pathLength={100}
                    style={{ animationDelay: `${idx * 0.45 + 0.2}s` }}
                    className={styles.flowCurvePulse}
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
            const isCurrent = client.id === currentClientId;
            return (
              <Link
                key={client.id}
                href={clientHref(client.id, client.clientId)}
                data-current={isCurrent ? "true" : undefined}
                className={cn(
                  styles.flowNodePill,
                  "h-10 justify-between pr-2 pl-1.5 text-left",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <McpClientBrandBadge id={client.id} className="size-6" />
                  <span className="truncate text-xs font-medium">{label}</span>
                </span>
                {isCurrent ? (
                  <span className="shrink-0 font-mono text-[9.5px] font-semibold uppercase text-brand-text">
                    {copy.currentTag}
                  </span>
                ) : (
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3 shrink-0 text-muted-foreground"
                  />
                )}
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

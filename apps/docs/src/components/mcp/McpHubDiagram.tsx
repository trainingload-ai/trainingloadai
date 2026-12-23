"use client";

import Image from "next/image";
import { isLocaleAllowedForPath, withLocalePath } from "@/lib/locale-url";
import { cn } from "@/lib/cn";
import {
  MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS,
  MCP_DIAGRAM_SUBPAGE_HREFS,
} from "@/lib/mcp-client-pages";
import {
  MCP_DIAGRAM_CLIENTS,
  MCP_DIAGRAM_SOURCES,
  MCP_HOME_CLIENTS,
  MCP_HOME_SOURCES,
  MCP_SELECT_CLIENT_EVENT,
  type McpClientId,
} from "@/lib/mcp-landing";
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

function TrainingLoadBrandMark() {
  return (
    <Image
      src="/LOGO.png"
      alt=""
      width={56}
      height={56}
      className="rounded-2xl"
    />
  );
}

function Connections({ nodes }: { nodes: readonly { id: string }[] }) {
  return (
    <svg
      className={styles.connections}
      viewBox="0 0 200 100"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g>
        {nodes.map(({ id }, index) => {
          const y = ((index + 0.5) * 100) / nodes.length;
          return (
            <path
              key={id}
              d={`M0 ${y} C96 ${y},104 50,200 50`}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </g>
    </svg>
  );
}

function selectClient(clientId: McpClientId) {
  window.history.replaceState(null, "", `#client=${clientId}`);
  window.dispatchEvent(
    new CustomEvent(MCP_SELECT_CLIENT_EVENT, { detail: { clientId } }),
  );
  document.getElementById("connect-client")?.scrollIntoView({ block: "start" });
}

export function McpHubDiagram({
  copy,
  lang,
  variant = "feature",
}: {
  variant?: "feature" | "home";
  copy: McpHubDiagramCopy;
  lang: string;
}) {
  const home = variant === "home";
  const sources = home ? MCP_HOME_SOURCES : MCP_DIAGRAM_SOURCES;
  const clients = home ? MCP_HOME_CLIENTS : MCP_DIAGRAM_CLIENTS;
  const fallback = home ? withLocalePath(lang, "/features/mcp") : undefined;

  function destination(subpage?: string) {
    if (subpage && isLocaleAllowedForPath(lang, subpage)) {
      return withLocalePath(lang, subpage);
    }
    return fallback;
  }

  return (
    <figure
      aria-label={copy.ariaLabel}
      data-testid="mcp-architecture-strip"
      className={cn(styles.hubDiagramCanvas, home && styles.homeDiagram)}
    >
      <div className={styles.nodeGroup}>
        <p>{copy.sourcesHeading}</p>
        <ul role="list">
          {sources.map(({ id, fixedLabel }) => {
            const href = destination(MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS[id]);
            const label = fixedLabel ?? copy.fitFilesLabel;
            return (
              <li key={id}>
                {href ? (
                  <a className={styles.node} href={href}>
                    <McpSourceBrandIcon id={id} className="size-7" />
                    {label}
                  </a>
                ) : (
                  <span className={styles.node}>
                    <McpSourceBrandIcon id={id} className="size-7" />
                    {label}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <Connections nodes={sources} />
      <div className={styles.archive}>
        <TrainingLoadBrandMark />
        <strong>{copy.hubTitle}</strong>
        <div>
          {copy.capabilities.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
      <Connections nodes={clients} />
      <div className={styles.nodeGroup}>
        <p>{copy.clientsHeading}</p>
        <ul role="list">
          {clients.map(({ id, clientId, fixedLabel }) => {
            const href = destination(MCP_DIAGRAM_SUBPAGE_HREFS[id]);
            return (
              <li key={id}>
                <a
                  className={styles.node}
                  href={href ?? "#connect-client"}
                  onClick={(event) => {
                    if (
                      href ||
                      !clientId ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return;
                    event.preventDefault();
                    selectClient(clientId);
                  }}
                >
                  <McpClientBrandBadge id={id} className="size-7" />
                  {fixedLabel ?? copy.anyMcpLabel}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

import type messages from "@trainingloadai/messages/docs/en.json";
import Image from "next/image";
import Link from "next/link";
import {
  MCP_DIAGRAM_CLIENTS,
  MCP_DIAGRAM_SOURCES,
  type McpDiagramClientId,
} from "@/lib/mcp-landing";
import { MCP_DIAGRAM_SUBPAGE_HREFS } from "@/lib/mcp-client-pages";
import { McpClientBrandGlyph, McpSourceBrandIcon } from "./McpBrandIcons";
import styles from "./mcp-client-page.module.css";

const clientOrder = ["gemini", "claude", "codex", "chatgpt", "grok", "anyMcp"];
const clients = MCP_DIAGRAM_CLIENTS.filter(({ id }) =>
  clientOrder.includes(id),
).sort((a, b) => clientOrder.indexOf(a.id) - clientOrder.indexOf(b.id));

function Connections({
  nodes,
  active,
}: {
  nodes: readonly { id: string }[];
  active?: McpDiagramClientId;
}) {
  return (
    <svg
      viewBox="0 0 200 100"
      aria-hidden="true"
      preserveAspectRatio="none"
      fill="none"
      className={styles.curves}
    >
      <g>
        {nodes.map(({ id }, index) => {
          const y = ((index + 0.5) * 100) / nodes.length;
          const d = `M0 ${y} C96 ${y},104 50,200 50`;
          return (
            <g key={id}>
              <path d={d} vectorEffect="non-scaling-stroke" />
              {id === active && (
                <path
                  d={d}
                  className={styles.live}
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export function McpClientFlowDiagram({
  currentClientId,
  copy,
}: {
  currentClientId: McpDiagramClientId;
  copy: typeof messages.mcpClientPages.common.data;
}) {
  return (
    <figure
      aria-label={copy.diagram}
      className={styles.flow}
      data-testid="mcp-client-flow-diagram"
    >
      <ul role="list">
        {MCP_DIAGRAM_SOURCES.map(({ id, fixedLabel }) => (
          <li key={id}>
            <McpSourceBrandIcon id={id} />
            {fixedLabel ?? copy.files}
          </li>
        ))}
      </ul>
      <Connections nodes={MCP_DIAGRAM_SOURCES} />
      <div className={styles.archive}>
        <Image
          src="/LOGO.png"
          alt=""
          width={64}
          height={64}
          className="rounded-2xl"
        />
        <strong>{copy.centerTitle}</strong>
        <div>
          {copy.capabilities.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
      <Connections nodes={clients} active={currentClientId} />
      <ul role="list">
        {clients.map(({ id, clientId, fixedLabel }) => (
          <li key={id}>
            <Link
              href={
                MCP_DIAGRAM_SUBPAGE_HREFS[id] ??
                (clientId
                  ? `/features/mcp#client=${clientId}`
                  : "/features/mcp")
              }
              aria-current={id === currentClientId ? "page" : undefined}
            >
              <McpClientBrandGlyph id={id} className="size-5" />
              {id === "claude" ? copy.claude : (fixedLabel ?? copy.all)}
            </Link>
          </li>
        ))}
      </ul>
    </figure>
  );
}

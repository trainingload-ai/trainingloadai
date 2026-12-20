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

const sources = MCP_DIAGRAM_SOURCES.filter(({ id }) =>
  ["garmin", "coros", "strava", "intervals", "appleHealth"].includes(id),
);
const clientOrder = ["gemini", "claude", "codex", "chatgpt", "grok"];
const clients = MCP_DIAGRAM_CLIENTS.filter(({ id }) =>
  clientOrder.includes(id),
).sort((a, b) => clientOrder.indexOf(a.id) - clientOrder.indexOf(b.id));

function Connections() {
  return (
    <svg
      viewBox="0 0 200 100"
      aria-hidden="true"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
    >
      <g>
        {sources.map(({ id }, index) => {
          const y = ((index + 0.5) * 100) / sources.length;
          return (
            <path
              key={id}
              d={`M0 ${y} C90 ${y},110 50,200 50`}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </g>
    </svg>
  );
}

export function McpClientFlowDiagram({
  currentClientId,
  ariaLabel,
  title,
}: {
  currentClientId: McpDiagramClientId;
  ariaLabel: string;
  title: string;
}) {
  return (
    <figure
      aria-label={ariaLabel}
      className={styles.flow}
      data-testid="mcp-client-flow-diagram"
    >
      <ul role="list">
        {sources.map(({ id, fixedLabel }) => (
          <li key={id}>
            <McpSourceBrandIcon id={id} />
            {fixedLabel}
          </li>
        ))}
      </ul>
      <Connections />
      <div className="grid justify-items-center gap-3 font-semibold">
        <Image
          src="/LOGO.png"
          alt=""
          width={64}
          height={64}
          className="rounded-xl"
        />
        {title}
      </div>
      <Connections />
      <ul role="list">
        {clients.map(({ id, clientId, fixedLabel }) => (
          <li key={id}>
            <Link
              href={
                MCP_DIAGRAM_SUBPAGE_HREFS[id] ??
                `/features/mcp#client=${clientId}`
              }
              aria-current={id === currentClientId ? "page" : undefined}
            >
              <McpClientBrandGlyph id={id} className="size-5" />
              {fixedLabel}
            </Link>
          </li>
        ))}
      </ul>
    </figure>
  );
}

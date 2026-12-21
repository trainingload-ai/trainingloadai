import type messages from "@trainingloadai/messages/docs/en.json";
import Image from "next/image";
import Link from "next/link";
import { MCP_DIAGRAM_SOURCES } from "@/lib/mcp-landing";
import {
  MCP_DIAGRAM_SUBPAGE_HREFS,
  type McpClientPageSlug,
} from "@/lib/mcp-client-pages";
import {
  McpClientBrandGlyph,
  McpSourceBrandIcon,
  type McpAnyClientIconId,
} from "./McpBrandIcons";
import styles from "./mcp-client-page.module.css";

type FlowClientNode = {
  id: McpClientPageSlug | "anyMcp";
  iconId: McpAnyClientIconId;
  href: string;
  fixedLabel?: string;
};

const FLOW_CLIENTS: readonly FlowClientNode[] = [
  {
    id: "claude",
    iconId: "claude",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.claude ?? "/features/mcp/claude",
    fixedLabel: "Claude",
  },
  {
    id: "claude-code",
    iconId: "claude",
    href: "/features/mcp/claude-code",
  },
  {
    id: "chatgpt",
    iconId: "chatgpt",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.chatgpt ?? "/features/mcp/chatgpt",
    fixedLabel: "ChatGPT",
  },
  {
    id: "gemini",
    iconId: "gemini",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.gemini ?? "/features/mcp/gemini",
    fixedLabel: "Gemini",
  },
  {
    id: "grok",
    iconId: "grok",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.grok ?? "/features/mcp/grok",
    fixedLabel: "Grok",
  },
  {
    id: "codex",
    iconId: "codex",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.codex ?? "/features/mcp/codex",
    fixedLabel: "Codex",
  },
  {
    id: "cursor",
    iconId: "cursor",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.cursor ?? "/features/mcp/cursor",
    fixedLabel: "Cursor",
  },
  {
    id: "anyMcp",
    iconId: "anyMcp",
    href: "/features/mcp",
  },
];

function Connections({
  nodes,
  active,
}: {
  nodes: readonly { id: string }[];
  active?: McpClientPageSlug;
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
  currentClientSlug,
  copy,
}: {
  currentClientSlug: McpClientPageSlug;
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
      <Connections nodes={FLOW_CLIENTS} active={currentClientSlug} />
      <ul role="list">
        {FLOW_CLIENTS.map(({ id, iconId, href, fixedLabel }) => (
          <li key={id}>
            <Link
              href={href}
              aria-current={id === currentClientSlug ? "page" : undefined}
            >
              <McpClientBrandGlyph id={iconId} className="size-5" />
              {id === "claude-code" ? copy.claude : (fixedLabel ?? copy.all)}
            </Link>
          </li>
        ))}
      </ul>
    </figure>
  );
}

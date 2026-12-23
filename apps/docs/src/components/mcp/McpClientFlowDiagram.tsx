import type messages from "@trainingloadai/messages/docs/en.json";
import Image from "next/image";
import Link from "next/link";
import { isLocaleAllowedForPath, withLocalePath } from "@/lib/locale-url";
import {
  MCP_HOME_SOURCES,
  type McpDiagramSourceId,
} from "@/lib/mcp-landing";
import {
  MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS,
  MCP_DIAGRAM_SUBPAGE_HREFS,
  type McpAiClientPageSlug,
  type McpClientPageSlug,
  type McpDataSourcePageSlug,
} from "@/lib/mcp-client-pages";
import {
  McpClientBrandGlyph,
  McpSourceBrandIcon,
  type McpAnyClientIconId,
} from "./McpBrandIcons";
import styles from "./mcp-client-page.module.css";

type FlowClientNode = {
  id: McpAiClientPageSlug | "workbuddy" | "anyMcp";
  iconId: McpAnyClientIconId;
  href?: string;
  fixedLabel?: string;
};

const SOURCE_ID_BY_SLUG: Record<McpDataSourcePageSlug, McpDiagramSourceId> = {
  garmin: "garmin",
  coros: "coros",
  "apple-health": "appleHealth",
  "intervals-icu": "intervals",
  strava: "strava",
  wahoo: "wahoo",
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
    id: "deepseek",
    iconId: "dsh",
    href: MCP_DIAGRAM_SUBPAGE_HREFS.dsh ?? "/features/mcp/deepseek",
    fixedLabel: "DSH",
  },
  {
    id: "workbuddy",
    iconId: "workbuddy",
    fixedLabel: "WorkBuddy",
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
  active?: string;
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
  lang = "en",
  currentClientSlug,
  copy,
}: {
  lang?: string;
  currentClientSlug: McpClientPageSlug;
  copy: typeof messages.mcpClientPages.common.data;
}) {
  const activeSourceId =
    currentClientSlug in SOURCE_ID_BY_SLUG
      ? SOURCE_ID_BY_SLUG[currentClientSlug as McpDataSourcePageSlug]
      : undefined;
  const activeClientId = activeSourceId ? undefined : currentClientSlug;

  return (
    <figure
      aria-label={copy.diagram}
      className={styles.flow}
      data-testid="mcp-client-flow-diagram"
    >
      <ul role="list">
        {MCP_HOME_SOURCES.map(({ id, fixedLabel }) => {
          const subpage = MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS[id];
          const href =
            subpage && isLocaleAllowedForPath(lang, subpage)
              ? withLocalePath(lang, subpage)
              : undefined;
          const label = fixedLabel ?? copy.files;
          return (
            <li key={id}>
              {href ? (
                <Link
                  href={href}
                  aria-current={id === activeSourceId ? "page" : undefined}
                >
                  <McpSourceBrandIcon id={id} />
                  {label}
                </Link>
              ) : (
                <span className={styles.flowStaticNode}>
                  <McpSourceBrandIcon id={id} />
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Connections nodes={MCP_HOME_SOURCES} active={activeSourceId} />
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
      <Connections nodes={FLOW_CLIENTS} active={activeClientId} />
      <ul role="list">
        {FLOW_CLIENTS.map(({ id, iconId, href, fixedLabel }) => {
          const resolvedHref =
            href && isLocaleAllowedForPath(lang, href)
              ? withLocalePath(lang, href)
              : undefined;
          const label =
            id === "claude-code" ? copy.claude : (fixedLabel ?? copy.all);
          return (
            <li key={id}>
              {resolvedHref ? (
                <Link
                  href={resolvedHref}
                  aria-current={id === activeClientId ? "page" : undefined}
                >
                  <McpClientBrandGlyph id={iconId} className="size-5" />
                  {label}
                </Link>
              ) : (
                <span className={styles.flowStaticNode}>
                  <McpClientBrandGlyph id={iconId} className="size-5" />
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

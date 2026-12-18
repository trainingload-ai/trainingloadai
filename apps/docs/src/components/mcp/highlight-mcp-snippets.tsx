import type { ReactNode } from "react";
import { highlight } from "fumadocs-core/highlight";
import { Pre } from "fumadocs-ui/components/codeblock";
import { MCP_CLIENTS, type McpClientSnippet } from "@/lib/mcp-landing";

const SHIKI_LANG_MAP = {
  bash: "bash",
  json: "json",
  toml: "toml",
  yaml: "yaml",
  url: "text",
} as const;

function collectAllClientSnippets(): McpClientSnippet[] {
  const all: McpClientSnippet[] = [];
  for (const client of MCP_CLIENTS) {
    if (client.snippets) {
      all.push(...client.snippets);
    }
    if (client.variants) {
      for (const variant of client.variants) {
        all.push(...variant.snippets);
      }
    }
  }
  return all;
}

/**
 * Pre-highlights all `/features/mcp` client configuration snippets on the server
 * using Fumadocs' bundled Shiki dual-theme highlighter so the client configurator
 * gets native syntax highlighting with zero client-side highlighter bundle cost.
 */
export async function highlightMcpClientSnippets(): Promise<
  Record<string, ReactNode>
> {
  const snippets = collectAllClientSnippets();
  const entries = await Promise.all(
    snippets.map(async (snippet) => {
      if (snippet.language === "url") {
        return [
          snippet.id,
          <Pre key={snippet.id} className="px-4 py-0.5">
            <code className="font-mono text-[13px] font-medium text-foreground">
              {snippet.code}
            </code>
          </Pre>,
        ] as const;
      }

      const rendered = await highlight(snippet.code, {
        lang: SHIKI_LANG_MAP[snippet.language],
        themes: {
          light: "github-light",
          dark: "github-dark",
        },
        components: {
          pre: (props) => <Pre {...props} />,
        },
      });
      return [snippet.id, rendered] as const;
    }),
  );

  return Object.fromEntries(entries);
}

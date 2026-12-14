import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

import { DocsTable } from "./DocsTable";

const globalCss = readFileSync(
  new URL("../app/global.css", import.meta.url),
  "utf8",
);

describe("DocsTable and global prose table layout", () => {
  it("wraps Markdown tables in a max-w-full horizontal scroll container marked with data-docs-table", () => {
    const html = renderToStaticMarkup(
      createElement(
        DocsTable,
        { "aria-label": "Day marker types" },
        createElement(
          "thead",
          null,
          createElement(
            "tr",
            null,
            createElement("th", null, "标记"),
            createElement("th", null, "适用场景"),
          ),
        ),
        createElement(
          "tbody",
          null,
          createElement(
            "tr",
            null,
            createElement("td", null, "休息"),
            createElement("td", null, "计划休息日或抽不出时间的日子"),
          ),
        ),
      ),
    );

    expect(html).toContain('data-docs-table="true"');
    expect(html).toContain("max-w-full");
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain('aria-label="Day marker types"');
    expect(html).toContain("<th>标记</th>");
    expect(html).toContain("<td>休息</td>");
  });

  it("scopes CJK table header and first-column anti-squish rules to prose tables and excludes .not-prose", () => {
    expect(globalCss).toContain(
      ':is(.docs-prose, [data-docs-table="true"])',
    );
    expect(globalCss).toContain(
      ":where(th):not(:where(.not-prose, .not-prose *))",
    );
    expect(globalCss).toContain(
      ":where(th:first-child, td:first-child):not(:where(.not-prose, .not-prose *))",
    );
    expect(globalCss).toContain("min-width: 5.5rem;");
    expect(globalCss).toContain("word-break: keep-all;");
    expect(globalCss).toContain("overflow-wrap: break-word;");
    expect(globalCss).toContain(
      "table:has(thead th:nth-child(4), tbody tr:first-child > td:nth-child(4))",
    );
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToolScorecardShell } from "../ToolScorecardShell";

describe("ToolScorecardShell", () => {
  it("renders a concise empty state without em-dash placeholders", () => {
    const html = renderToStaticMarkup(
      <ToolScorecardShell
        id="result"
        title="FTP Scorecard"
        empty
        emptyMessage="Enter your test power to calculate FTP."
      >
        <div>247 W</div>
      </ToolScorecardShell>,
    );
    expect(html).toContain('id="result"');
    expect(html).toContain('data-slot="tool-scorecard"');
    expect(html).toContain('data-empty="true"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("FTP Scorecard");
    expect(html).toContain("Trainingload.ai");
    expect(html).toContain("Enter your test power to calculate FTP.");
    expect(html).not.toContain("247 W");
    expect(html).not.toContain(">—<");
  });

  it("renders children when populated and supports article landmark", () => {
    const html = renderToStaticMarkup(
      <ToolScorecardShell
        as="article"
        title="TSS Report"
        titleAs="span"
        empty={false}
      >
        <strong>96</strong>
      </ToolScorecardShell>,
    );
    expect(html).toMatch(/^<article /);
    expect(html).toContain('data-empty="false"');
    expect(html).toContain("<strong>96</strong>");
  });
});

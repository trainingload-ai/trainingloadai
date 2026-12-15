import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import yaml from "yaml";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "./seo-metadata";

const source = readFileSync(
  new URL(
    "../../content/docs/en/metrics/physiology/lactate-threshold.mdx",
    import.meta.url,
  ),
  "utf8",
);
const [, frontmatter, body] = source.split(/^---$/m);

describe("English lactate threshold guide", () => {
  it("keeps the definition distinct from the calculator in search", () => {
    const { seoTitle, seoDescription, keywords } = yaml.parse(frontmatter);
    expect(seoTitle).toMatch(/what is lactate threshold/i);
    expect(seoTitle).not.toMatch(/calculator/i);
    expect(keywords).not.toContain("lactate threshold calculator");
    expect(seoDisplayUnits(seoTitle)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(seoDescription)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );
  });

  it("offers estimates first and measured curves second before the first section", () => {
    const intro = body.split(/^## /m)[0];
    expect(intro).toMatch(/^# .+\s+<DocsToolCtaCard/m);
    expect(intro).toMatch(
      /primary=\{\{\s*href: "\/lactate-threshold-calculator"/,
    );
    expect(intro).toMatch(
      /secondary=\{\{\s*href: "\/lactate-curve-calculator"/,
    );
    expect(body.match(/<DocsToolCtaCard/g)).toHaveLength(1);
  });
});

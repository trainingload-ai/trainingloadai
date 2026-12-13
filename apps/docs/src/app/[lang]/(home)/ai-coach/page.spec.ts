import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const homeDir = fileURLToPath(new URL("..", import.meta.url));
const aiCoachPageSource = readFileSync(
  new URL("./page.tsx", import.meta.url),
  "utf8",
);

const ALLOWED_DYNAMIC_HOME_PAGES = new Set([
  // Server-side shareable URL query parameter calculators
  "heart-rate-zones-calculator/page.tsx",
  "max-heart-rate-calculator/page.tsx",
  "power-zones-calculator/page.tsx",
  "race-time-predictor/page.tsx",
  "running-pace-calculator/page.tsx",
  "training-load-calculator/page.tsx",
  "tss-calculator/page.tsx",
  "vdot-calculator/page.tsx",
  "vo2-max-calculator/page.tsx",
  "workout-editor/page.tsx",
  "zone-2-heart-rate-calculator/page.tsx",
  // Redirect aliases and retired tombstone
  "estimate-cp/page.tsx",
  "fit-view/page.tsx",
  "fitness-chart/page.tsx",
  "gpx-converter/page.tsx",
  "vo2max-calculator/page.tsx",
  "vdot-training-plan-generator/page.tsx",
]);

function collectHomePageFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectHomePageFiles(fullPath));
    } else if (entry.name === "page.tsx") {
      results.push(fullPath);
    }
  }
  return results.sort();
}

describe("AI Coach collection page", () => {
  it("statically generates all locales and marks the Hero image with preload + fetchPriority high", () => {
    expect(aiCoachPageSource).toContain("export function generateStaticParams");
    expect(aiCoachPageSource).toContain("setRequestLocale(lang)");
    expect(aiCoachPageSource).toContain('fetchPriority="high"');
    expect(aiCoachPageSource).toContain("preload");
    expect(aiCoachPageSource).not.toMatch(/\bpriority\b/);
  });
});

describe("Public (home) SEO & calculator SSG contract", () => {
  it("exports generateStaticParams on every non-dynamic public SEO landing and calculator route", () => {
    const pageFiles = collectHomePageFiles(homeDir);
    const missingStaticParams: string[] = [];

    for (const filePath of pageFiles) {
      const rel = relative(homeDir, filePath).replaceAll("\\", "/");
      if (ALLOWED_DYNAMIC_HOME_PAGES.has(rel)) continue;
      const source = readFileSync(filePath, "utf8");
      if (!source.includes("generateStaticParams")) {
        missingStaticParams.push(rel);
      }
    }

    expect(missingStaticParams).toEqual([]);
  });
});

import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { DOCS_DIAGRAMS, resolveDocsDiagram } from "./docs-diagram";
import { renderLLMText } from "./llm-text";

const docsRoot = path.resolve(import.meta.dirname, "../..");
const publicRoot = path.join(docsRoot, "public");
const contentRoot = path.join(docsRoot, "content/docs");

async function walkMdx(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const fullPath = path.join(directory, entry.name);
      return entry.isDirectory()
        ? walkMdx(fullPath)
        : entry.name.endsWith(".mdx")
          ? [fullPath]
          : [];
    }),
  );
  return nested.flat();
}

describe("documentation diagrams", () => {
  it("resolves zh assets for zh locale and falls back to en for other locales", () => {
    const zh = resolveDocsDiagram({
      id: "workout-sync-7day-rolling-window",
      locale: "zh",
    });
    expect(zh?.lightSrc).toBe(
      "/docs/diagrams/zh/workout-sync-7day-rolling-window.webp",
    );
    expect(zh?.darkSrc).toBe(
      "/docs/diagrams/zh/workout-sync-7day-rolling-window-dark.webp",
    );

    const fr = resolveDocsDiagram({
      id: "workout-sync-7day-rolling-window",
      locale: "fr",
    });
    expect(fr?.lightSrc).toBe(
      "/docs/diagrams/en/workout-sync-7day-rolling-window.webp",
    );
    expect(fr?.darkSrc).toBe(
      "/docs/diagrams/en/workout-sync-7day-rolling-window-dark.webp",
    );

    expect(
      resolveDocsDiagram({ id: "missing-diagram", locale: "en" }),
    ).toBeUndefined();
  });

  it("verifies every registered diagram asset exists in light and dark with matching dimensions", async () => {
    for (const entry of Object.values(DOCS_DIAGRAMS)) {
      for (const locale of ["en", "zh"] as const) {
        const pair = entry.assets[locale];
        const lightFile = path.join(publicRoot, pair.light.replace(/^\/+/, ""));
        const darkFile = path.join(publicRoot, pair.dark.replace(/^\/+/, ""));
        const lightMeta = await sharp(await fs.readFile(lightFile)).metadata();
        const darkMeta = await sharp(await fs.readFile(darkFile)).metadata();

        expect(lightMeta.width).toBe(entry.width);
        expect(lightMeta.height).toBe(entry.height);
        expect(darkMeta.width).toBe(entry.width);
        expect(darkMeta.height).toBe(entry.height);
      }
    }
  });

  it("ensures every DocsDiagram reference in MDX resolves to a registered diagram", async () => {
    const files = await walkMdx(contentRoot);
    const idPattern = /<DocsDiagram\b[\s\S]*?\bid="([^"]+)"/g;
    const referenced = new Set<string>();

    for (const file of files) {
      const source = await fs.readFile(file, "utf8");
      for (const match of source.matchAll(idPattern)) {
        const id = match[1];
        expect(
          id in DOCS_DIAGRAMS,
          `Unknown DocsDiagram id "${id}" in ${path.relative(docsRoot, file)}`,
        ).toBe(true);
        referenced.add(id);
      }
    }

    for (const id of Object.keys(DOCS_DIAGRAMS)) {
      expect(
        referenced.has(id),
        `Registered diagram "${id}" is not referenced by any MDX document`,
      ).toBe(true);
    }
  });

  it("renders DocsDiagram cleanly in LLM markdown text output", async () => {
    const markdown = await renderLLMText(
      {
        url: "/zh/docs/guide/workout-sync-to-devices",
        data: {
          title: "将计划课表同步到运动设备",
          getText: async () =>
            '<DocsDiagram id="workout-sync-7day-rolling-window" title="7 天滚动同步窗口" description="说明未来 7 天如何自动滚动同步。" />',
        },
      },
      "https://www.trainingload.ai",
    );

    expect(markdown).not.toContain("<DocsDiagram");
    expect(markdown).toContain("**7 天滚动同步窗口**");
    expect(markdown).toContain("说明未来 7 天如何自动滚动同步。");
    expect(markdown).toContain(
      "https://www.trainingload.ai/docs/diagrams/zh/workout-sync-7day-rolling-window.webp",
    );
  });
});

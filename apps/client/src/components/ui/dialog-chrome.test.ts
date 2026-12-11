import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dialogChromeCssPath = path.resolve(__dirname, "dialog-chrome.css");

describe("dialog-chrome.css cascade safety", () => {
  it("wraps dialog layout rules inside @layer components and does not force input/select backgrounds", () => {
    const css = fs.readFileSync(dialogChromeCssPath, "utf8");
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "").trim();

    expect(withoutComments.startsWith("@layer components")).toBe(true);
    expect(withoutComments).not.toMatch(/var\(--input-surface\)/);
    expect(withoutComments).not.toMatch(/select-trigger/);
    expect(withoutComments).not.toMatch(/\binput\s*\[/);
    expect(withoutComments).not.toMatch(/\bselect\b/);
    expect(withoutComments).not.toMatch(/\[data-dialog-actions\]/);
    expect(withoutComments).not.toMatch(/\.tl-dialog-footer\s*>/);
  });
});

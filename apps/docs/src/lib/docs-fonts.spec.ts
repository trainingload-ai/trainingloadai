import { describe, expect, it, vi } from "vitest";

const localFontCalls: Array<Record<string, unknown>> = [];

vi.mock("next/font/local", () => ({
  default: (options: Record<string, unknown>) => {
    localFontCalls.push(options);
    return {
      variable: `mock-${String(options.variable)}`,
      className: `mock-class-${String(options.variable)}`,
      style: { fontFamily: "mock" },
    };
  },
}));

describe("docs-fonts configuration and CJK preload policy", () => {
  it("enables metric-adjusted fallbacks and disables unconditional Latin preloads", async () => {
    const { docsFontVariables, getDocsFontVariables, isCjkLocale } =
      await import("./docs-fonts");

    expect(localFontCalls).toHaveLength(2);
    for (const call of localFontCalls) {
      expect(call.preload).toBe(false);
      expect(call.adjustFontFallback).toBe("Arial");
    }

    expect(docsFontVariables).toContain("--docs-ui-font");
    expect(docsFontVariables).toContain("--docs-display-font");

    expect(isCjkLocale("zh")).toBe(true);
    expect(isCjkLocale("zh-hant")).toBe(true);
    expect(isCjkLocale("ja")).toBe(true);
    expect(isCjkLocale("ko")).toBe(true);
    expect(isCjkLocale("en")).toBe(false);
    expect(isCjkLocale("de")).toBe(false);

    expect(getDocsFontVariables("zh")).toBeUndefined();
    expect(getDocsFontVariables("zh-hant")).toBeUndefined();
    expect(getDocsFontVariables("ja")).toBeUndefined();
    expect(getDocsFontVariables("ko")).toBeUndefined();
    expect(getDocsFontVariables("en")).toBe(docsFontVariables);
  });
});

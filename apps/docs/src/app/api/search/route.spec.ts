import { expect, it, vi } from "vitest";
import { createFromSource } from "fumadocs-core/search/server";
import "./route";

vi.mock("@/lib/source", () => ({ source: {} }));
vi.mock("fumadocs-core/search/server", () => ({
  createFromSource: vi.fn(() => ({})),
}));

it("bounds Korean normalization entries and evicts in insertion order", () => {
  const options = vi.mocked(createFromSource).mock.calls[0][1];
  const { tokenizer } = (
    options?.localeMap?.ko as {
      components: {
        tokenizer: {
          normalizationCache: Map<string, string>;
          normalizeToken(
            prop: string,
            token: string,
            withCache?: boolean,
          ): string;
        };
      };
    }
  ).components;
  const cache = tokenizer.normalizationCache;
  for (let i = 0; i < 4096; i++) tokenizer.normalizeToken("title", `검색${i}`);
  expect(tokenizer.normalizeToken("title", "Ａ", false)).toBe("a");
  tokenizer.normalizeToken("title", "A".repeat(1024));
  expect(cache.has("ko:title:검색0")).toBe(true);
  expect(tokenizer.normalizeToken("title", "Ａ")).toBe("a");
  expect(cache.size).toBe(4096);
  expect(cache.has("ko:title:검색0")).toBe(false);
  expect(cache.has("ko:title:검색1")).toBe(true);
  expect(cache.get("ko:title:Ａ")).toBe("a");
});

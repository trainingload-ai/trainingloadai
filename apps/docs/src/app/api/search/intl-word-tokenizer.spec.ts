import { describe, expect, it } from "vitest";
import {
  createIntlWordTokenizer,
  MAX_NORMALIZATION_CACHE_SIZE,
} from "./intl-word-tokenizer";

describe("docs search intl word tokenizer", () => {
  it("caps normalizationCache at MAX_NORMALIZATION_CACHE_SIZE (20,000)", () => {
    expect(MAX_NORMALIZATION_CACHE_SIZE).toBe(20_000);
    const tokenizer = createIntlWordTokenizer("ko");

    for (let i = 0; i < MAX_NORMALIZATION_CACHE_SIZE + 1_500; i += 1) {
      tokenizer.normalizeToken("content", `토큰_${i}`);
    }

    expect(tokenizer.normalizationCache.size).toBeLessThanOrEqual(
      MAX_NORMALIZATION_CACHE_SIZE,
    );
    expect(tokenizer.normalizationCache.size).toBe(
      MAX_NORMALIZATION_CACHE_SIZE,
    );
  });

  it("retains recently accessed tokens under LRU eviction", () => {
    const tokenizer = createIntlWordTokenizer("ko", 3);

    tokenizer.normalizeToken("title", "alpha");
    tokenizer.normalizeToken("title", "beta");
    tokenizer.normalizeToken("title", "gamma");
    // Touch "alpha" so "beta" becomes the least recently used entry.
    tokenizer.normalizeToken("title", "alpha");
    tokenizer.normalizeToken("title", "delta");

    expect(tokenizer.normalizationCache.size).toBe(3);
    expect(tokenizer.normalizationCache.has("ko:title:alpha")).toBe(true);
    expect(tokenizer.normalizationCache.has("ko:title:beta")).toBe(false);
    expect(tokenizer.normalizationCache.has("ko:title:gamma")).toBe(true);
    expect(tokenizer.normalizationCache.has("ko:title:delta")).toBe(true);
  });
});

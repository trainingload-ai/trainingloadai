import { describe, expect, it } from "vitest";

import { formatNewUserGiftCredits } from "./offer-content";

describe("formatNewUserGiftCredits", () => {
  it("preserves locale formatting for supported locales", () => {
    for (const locale of ["en", "zh", "de", "pt-BR", "fr", "ja"] as const) {
      expect(formatNewUserGiftCredits(1_000, locale)).toBe(
        new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
          1_000,
        ),
      );
    }
  });

  it("falls back to English without throwing RangeError for invalid BCP-47 route segments", () => {
    for (const invalidTag of [
      "plan",
      "docs",
      "blog",
      "converter",
      "404",
      "free-ai-workout-review",
      "",
    ]) {
      expect(() => formatNewUserGiftCredits(1_000, invalidTag)).not.toThrow();
      expect(formatNewUserGiftCredits(1_000, invalidTag)).toBe("1,000");
    }
  });

  it("falls back to English for syntactically valid but unsupported English route words", () => {
    for (const unsupportedWord of ["pricing", "tools"]) {
      expect(formatNewUserGiftCredits(1_000, unsupportedWord)).toBe("1,000");
    }
  });
});

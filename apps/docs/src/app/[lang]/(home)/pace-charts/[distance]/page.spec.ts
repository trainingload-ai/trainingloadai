import { describe, expect, it } from "vitest";
import Page, { generateMetadata } from "./page";

describe("pace chart route validation", () => {
  it.each(["unknown", "constructor", "toString", "__proto__"])(
    "returns not found without failing metadata for %s",
    async (distance) => {
      const props = { params: Promise.resolve({ lang: "en", distance }) };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    },
  );
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./CustomHeader.tsx", import.meta.url),
  "utf8",
);
const localeLinkSource = readFileSync(
  new URL("./CustomHeaderLocaleLink.tsx", import.meta.url),
  "utf8",
);
const shellSource = readFileSync(
  new URL("./layout/DocsMarketingShell.tsx", import.meta.url),
  "utf8",
);

describe("CustomHeader stacking order", () => {
  it("keeps the header controls above the release banner", () => {
    expect(source).toContain('className="relative z-20 mx-auto flex h-16');
    expect(source).toContain("max-w-[1440px]");
    expect(source).toContain('className="relative z-10"');
  });

  it("isolates useSearchParams in micro Suspense leaf components so header and banner render in SSG HTML without CLS", () => {
    expect(source).not.toContain("useSearchParams");
    expect(source).toContain("CustomHeaderLocaleSwitcher");
    expect(source).toContain("CustomHeaderLocaleLink");
    expect(localeLinkSource).toContain("useSearchParams");
    expect(localeLinkSource).toContain("<Suspense");
    expect(shellSource).not.toContain("<Suspense");
    expect(shellSource).toContain("<CustomHeader newUserGift={newUserGift} />");
  });
});

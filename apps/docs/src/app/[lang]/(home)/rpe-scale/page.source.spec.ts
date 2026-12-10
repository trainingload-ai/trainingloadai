import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isEnglishOnlyIndexedPath } from "@/lib/locale-url";
import { RPE_SCALE_PATH } from "@/lib/rpe-scale-content";

const docsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../..",
);

describe("RPE scale page source & SEO contract", () => {
  it("keeps /rpe-scale multilingual (NOT restricted to English-only)", () => {
    expect(isEnglishOnlyIndexedPath(RPE_SCALE_PATH)).toBe(false);
  });

  it("includes static 1200x900 PNG asset on disk and wires upgraded sections, links, and schema", async () => {
    const page = await readFile(new URL("./page.tsx", import.meta.url), "utf8");
    const client = await readFile(
      new URL("./client.tsx", import.meta.url),
      "utf8",
    );
    const css = await readFile(
      new URL("./rpe-scale.module.css", import.meta.url),
      "utf8",
    );
    const layout = await readFile(
      new URL("./layout.tsx", import.meta.url),
      "utf8",
    );

    const pngPath = path.join(
      docsRoot,
      "public",
      "images",
      "charts",
      "rpe-scale-1-10-vs-borg-6-20-chart.png",
    );
    expect(existsSync(pngPath)).toBe(true);

    // Client messages namespace registered in layout
    expect(layout).toContain('createClientMessagesLayout(["rpeScale.calculator"])');

    // Required components & JSON-LD
    expect(page).toContain("<RpeScaleClient");
    expect(page).toContain("<RpeTableHighlight");
    expect(page).toContain("webApplicationSchema");
    expect(page).toContain("faqPageSchema");
    expect(page).toContain("breadcrumbSchema");
    expect(page).toContain("RPE_BORG_BANDS");
    expect(page).toContain("data-rpe-band");
    expect(page).toContain('data-testid="rpe-meaning-box"');

    // Verified outbound internal links
    expect(page).toContain("/heart-rate-zones-calculator");
    expect(page).toContain("/zone-2-heart-rate-calculator");
    expect(page).toContain("/tss-calculator");
    expect(page).toContain("/training-load-calculator");
    expect(page).toContain("/5k-training-plan");

    // URL sync & history.state preservation
    expect(client).toContain("useLayoutEffect");
    expect(client).toContain("urlReady");
    expect(client).toContain("window.history.replaceState(window.history.state");

    // Borderless tonal CSS + highlighted row contrast exclusions
    expect(css).toContain('not([data-active="true"])');
    expect(css).toContain("container-type: inline-size");
    expect(css).toContain("@supports not (opacity: progress(1, 0, 100))");
  });
});

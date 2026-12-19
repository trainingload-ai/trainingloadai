import "@/i18n/mock-server-translations";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import TreadmillPaceCalculatorPage, { generateMetadata } from "./page";

const EXPECTED_EN_DESCRIPTION =
  "At 7.5 mph, treadmill pace is 8:00/mi (4:58/km). Free treadmill speed calculator for mph to km/h, 0–12% incline road pace, and printable charts.";

describe("/treadmill-pace-calculator EN meta description experiment", () => {
  it("renders the exact single-variable EN meta description with zero drift to title, H1, or zh copy", async () => {
    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });

    expect(enMeta.title).toBe(
      "Treadmill Pace Chart & Calculator — mph/kph & Incline",
    );
    expect(enMeta.description).toBe(EXPECTED_EN_DESCRIPTION);
    expect(enMeta.openGraph?.description).toBe(EXPECTED_EN_DESCRIPTION);
    expect(enMeta.twitter?.description).toBe(EXPECTED_EN_DESCRIPTION);
    expect(enMeta.robots).toMatchObject({ index: true, follow: true });

    const enHtml = renderToStaticMarkup(
      await TreadmillPaceCalculatorPage({
        params: Promise.resolve({ lang: "en" }),
      }),
    );
    expect(enHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(enHtml).toContain("Treadmill Pace Chart &amp; Calculator");

    const zhMeta = await generateMetadata({
      params: Promise.resolve({ lang: "zh" }),
    });
    expect(zhMeta.robots).toMatchObject({ index: false, follow: true });

    const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(source).toContain(
      "免费跑步机配速计算器与对照表：输入 km/h 或 mph 与坡度（0%–12%），用 ACSM 代谢公式换算等效户外路跑配速及 5K、10K、半马、全马用时，支持高清表图下载。",
    );
  });
});

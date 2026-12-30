// @vitest-environment jsdom

import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopographicPageHero, splitCjkTitleClauses } from "./TopographicPageHero";

const DOCS_ROOT = path.resolve(process.cwd());
const HERO_CSS = fs.readFileSync(
  path.join(DOCS_ROOT, "src/components/TopographicPageHero.module.css"),
  "utf8",
);

const ADOPTED_PAGES = [
  {
    name: "race-time-predictor",
    pagePath: "src/app/[lang]/(home)/race-time-predictor/page.tsx",
    cssPath: "src/app/[lang]/(home)/race-time-predictor/race-time-predictor.module.css",
  },
  {
    name: "running-pace-calculator",
    pagePath: "src/app/[lang]/(home)/running-pace-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/running-pace-calculator/running-pace-calculator.module.css",
  },
  {
    name: "vdot-calculator",
    pagePath: "src/app/[lang]/(home)/vdot-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/vdot-calculator/vdot-calculator.module.css",
  },
  {
    name: "training-load",
    pagePath: "src/app/[lang]/(home)/training-load/page.tsx",
    cssPath: null,
  },
  {
    name: "fit-file-viewer",
    pagePath: "src/app/[lang]/(home)/fit-file-viewer/client.tsx",
    cssPath: null,
  },
  {
    name: "tools",
    pagePath: "src/app/[lang]/(home)/tools/page.tsx",
    cssPath: null,
  },
  {
    name: "workout-editor",
    pagePath: "src/app/[lang]/(home)/workout-editor/page.tsx",
    cssPath: "src/app/[lang]/(home)/workout-editor/workout-editor.module.css",
  },
  {
    name: "lactate-curve-calculator",
    pagePath: "src/app/[lang]/(home)/lactate-curve-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/lactate-curve-calculator/lactate-curve.module.css",
  },
  {
    name: "vo2-max-calculator",
    pagePath: "src/app/[lang]/(home)/vo2-max-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/vo2-max-calculator/vo2-max-calculator.module.css",
  },
  {
    name: "ftp-calculator",
    pagePath: "src/app/[lang]/(home)/ftp-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/ftp-calculator/ftp-calculator.module.css",
  },
  {
    name: "tss-calculator",
    pagePath: "src/app/[lang]/(home)/tss-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/tss-calculator/tss-calculator.module.css",
  },
  {
    name: "training-load-calculator",
    pagePath: "src/app/[lang]/(home)/training-load-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/training-load-calculator/training-load-calculator.module.css",
  },
  {
    name: "critical-power-calculator",
    pagePath: "src/app/[lang]/(home)/critical-power-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/critical-power-calculator/critical-power-calculator.module.css",
  },
  {
    name: "css-calculator",
    pagePath: "src/app/[lang]/(home)/css-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/css-calculator/css-calculator.module.css",
  },
  {
    name: "lactate-threshold-calculator",
    pagePath: "src/app/[lang]/(home)/lactate-threshold-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/lactate-threshold-calculator/lactate-threshold-calculator.module.css",
  },
  {
    name: "max-heart-rate-calculator",
    pagePath: "src/app/[lang]/(home)/max-heart-rate-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/max-heart-rate-calculator/max-heart-rate-calculator.module.css",
  },
  {
    name: "heart-rate-zones-calculator",
    pagePath: "src/app/[lang]/(home)/heart-rate-zones-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/heart-rate-zones-calculator/heart-rate-zones-calculator.module.css",
  },
  {
    name: "zone-2-heart-rate-calculator",
    pagePath: "src/app/[lang]/(home)/zone-2-heart-rate-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/zone-2-heart-rate-calculator/zone-2-heart-rate-calculator.module.css",
  },
  {
    name: "brick-workout",
    pagePath: "src/app/[lang]/(home)/brick-workout/page.tsx",
    cssPath: null,
  },
  {
    name: "power-zones-calculator",
    pagePath: "src/app/[lang]/(home)/power-zones-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/power-zones-calculator/power-zones-calculator.module.css",
  },
  {
    name: "converter",
    pagePath: "src/app/[lang]/(home)/converter/client.tsx",
    cssPath: "src/components/calculators/tool-page.module.css",
  },
  {
    name: "fit-course-converter",
    pagePath: "src/app/[lang]/(home)/fit-course-converter/client.tsx",
    cssPath: "src/components/calculators/tool-page.module.css",
  },
  {
    name: "converter-direction",
    pagePath: "src/components/ConverterDirectionClient.tsx",
    cssPath: "src/components/calculators/tool-page.module.css",
  },
  {
    name: "tcx-to-fit",
    pagePath: "src/components/TcxToFitClient.tsx",
    cssPath: "src/components/calculators/tool-page.module.css",
  },
  {
    name: "free-ai-workout-review",
    pagePath: "src/app/[lang]/(home)/free-ai-workout-review/client.tsx",
    cssPath: "src/app/[lang]/(home)/free-ai-workout-review/workout-review.module.css",
  },
  {
    name: "rpe-scale",
    pagePath: "src/app/[lang]/(home)/rpe-scale/page.tsx",
    cssPath: "src/app/[lang]/(home)/rpe-scale/rpe-scale.module.css",
  },
  {
    name: "treadmill-pace-calculator",
    pagePath: "src/app/[lang]/(home)/treadmill-pace-calculator/page.tsx",
    cssPath: "src/app/[lang]/(home)/treadmill-pace-calculator/treadmill-pace-calculator.module.css",
  },
] as const;

describe("TopographicPageHero", () => {
  it("renders the shared topographic atmosphere, green-dot badge, single H1, and collapsible subtitle", () => {
    const html = renderToStaticMarkup(
      <TopographicPageHero
        badge="跑步工具"
        title="完赛时间预测"
        subtitle="输入近期比赛成绩，查看等效完赛时间及配速。"
        expandLabel="展开全文"
        collapseLabel="收起"
      />,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const header = doc.querySelector('header[data-shared-hero="topographic"]');

    expect(header).not.toBeNull();
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
    expect(header?.querySelector("h1")?.textContent).toBe("完赛时间预测");

    const badge = header?.querySelector('[data-hero-badge="true"]');
    expect(badge?.textContent).toBe("跑步工具");
    expect(badge?.querySelector('span[aria-hidden="true"]')).not.toBeNull();

    const svg = header?.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.querySelectorAll("path")).toHaveLength(10);

    const toggle = header?.querySelector('button[aria-expanded="false"]');
    expect(toggle?.textContent).toContain("展开全文");
    expect(toggle?.getAttribute("aria-controls")).toBeTruthy();

    expect(doc.querySelector('nav[aria-label*="Breadcrumb" i]')).toBeNull();
  });

  it("supports bleed mode and optional page-specific footer slot without duplicating markup", () => {
    const html = renderToStaticMarkup(
      <TopographicPageHero
        badge="训练负荷"
        title="训练负荷与恢复"
        subtitle="统一追踪 CTL、ATL、TSB。"
        bleed
      >
        <div data-testid="hero-slot">CTA</div>
      </TopographicPageHero>,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const header = doc.querySelector('header[data-shared-hero="topographic"]');

    expect(header?.className).toMatch(/bleed/);
    expect(header?.querySelector('[data-testid="hero-slot"]')?.textContent).toBe(
      "CTA",
    );
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
  });

  it("renders optional breadcrumb trail without a green-dot badge when breadcrumb is passed", () => {
    const html = renderToStaticMarkup(
      <TopographicPageHero
        breadcrumb={
          <nav aria-label="Breadcrumbs">
            <ol>
              <li>
                <Link href="/">Home</Link>
              </li>
              <li>
                <Link href="/trust" aria-current="page">
                  Trust &amp; Security
                </Link>
              </li>
            </ol>
          </nav>
        }
        title="Trust, Privacy & Security"
        subtitle="Open-source and auditable."
      />,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const header = doc.querySelector('header[data-shared-hero="topographic"]');

    expect(header?.querySelector('[data-hero-badge="true"]')).toBeNull();
    expect(header?.querySelector('nav[aria-label="Breadcrumbs"]')).not.toBeNull();
    expect(header?.querySelector('a[aria-current="page"]')?.textContent).toBe(
      "Trust & Security",
    );
  });

  it("splits multi-clause CJK headings at punctuation boundaries while preserving exact H1 text", () => {
    expect(splitCjkTitleClauses("完赛时间预测")).toBeNull();
    expect(splitCjkTitleClauses("VDOT 计算器")).toBeNull();
    expect(splitCjkTitleClauses("Running Pace Calculator")).toBeNull();
    expect(
      splitCjkTitleClauses("跑步配速计算器：配速换算、马拉松配速表与时速对照"),
    ).toEqual(["跑步配速计算器：", "配速换算、", "马拉松配速表与时速对照"]);
    expect(
      splitCjkTitleClauses("把训练负荷与 24×7 恢复信号，直接变成下一堂课的决策"),
    ).toEqual(["把训练负荷与 24×7 恢复信号，", "直接变成下一堂课的决策"]);
    expect(
      splitCjkTitleClauses("ハーフマラソン平均タイム｜男女・年代別レベル目安"),
    ).toEqual(["ハーフマラソン平均タイム｜", "男女・年代別レベル目安"]);
    expect(
      splitCjkTitleClauses("5km（5キロ）ランニング平均タイム｜男女・年代別レベル目安"),
    ).toEqual(["5km（5キロ）ランニング平均タイム｜", "男女・年代別レベル目安"]);
    expect(
      splitCjkTitleClauses("10km（10キロ）ランニング平均タイム｜男女・年代別レベル目安"),
    ).toEqual(["10km（10キロ）ランニング平均タイム｜", "男女・年代別レベル目安"]);
    expect(
      splitCjkTitleClauses("フルマラソン平均タイム（男女・年齢別）"),
    ).toEqual(["フルマラソン平均タイム", "（男女・年齢別）"]);
    expect(splitCjkTitleClauses("歩数から距離（km）を自動計算")).toBeNull();

    const html = renderToStaticMarkup(
      <TopographicPageHero
        badge="训练负荷"
        title="把训练负荷与 24×7 恢复信号，直接变成下一堂课的决策"
        subtitle="统一追踪 CTL、ATL、TSB。"
      />,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const h1 = doc.querySelector("h1");
    expect(h1?.textContent).toBe(
      "把训练负荷与 24×7 恢复信号，直接变成下一堂课的决策",
    );
    expect(h1?.querySelectorAll("span")).toHaveLength(2);
  });

  it("consumes design tokens without hardcoded color literals and keeps forced-colors & reflow rules", () => {
    expect(HERO_CSS).toContain("var(--brand)");
    expect(HERO_CSS).toContain("var(--brand-soft)");
    expect(HERO_CSS).toContain("var(--brand-text)");
    expect(HERO_CSS).toContain("var(--foreground)");
    expect(HERO_CSS).toContain("var(--muted-foreground)");
    expect(HERO_CSS).toContain("var(--tl-font-display)");
    expect(HERO_CSS).toContain("@media (forced-colors: active)");
    expect(HERO_CSS).toContain("overflow-wrap: break-word");
    expect(HERO_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it.each(ADOPTED_PAGES)(
    "is genuinely shared by $name without private duplicated hero styles",
    ({ pagePath, cssPath }) => {
      const pageSource = fs.readFileSync(path.join(DOCS_ROOT, pagePath), "utf8");
      expect(pageSource).toContain('from "@/components/TopographicPageHero"');
      expect(pageSource).toContain("<TopographicPageHero");
      expect(pageSource).not.toMatch(/<h1\b/);
      expect(pageSource).not.toContain("function TopographicToolBanner");
      expect(pageSource).not.toMatch(/aria-label=["']Breadcrumb["']/i);

      if (cssPath) {
        const cssSource = fs.readFileSync(path.join(DOCS_ROOT, cssPath), "utf8");
        expect(cssSource).not.toMatch(
          /\.hero(?:Banner|Atmosphere|Glow|Contours|Inner|Badge|BadgeDot|Title|SubtitleWrap|Subtitle|Header)\b/,
        );
        // Prevent vertical clipping of the hero atmosphere extending above the hero into the release banner seam.
        expect(cssSource).not.toMatch(/\.page\s*\{[^}]*\boverflow:\s*(?:clip|hidden)\b/s);
      } else if (pagePath.includes("fit-file-viewer")) {
        expect(pageSource).toContain("!overflow-y-visible");
      }
    },
  );
});

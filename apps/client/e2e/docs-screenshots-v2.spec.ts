import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const require = createRequire(import.meta.url);
const sharp = require(
  require.resolve("sharp", {
    paths: [
      resolve(process.cwd(), "../docs"),
      resolve(process.cwd(), "../.."),
      process.cwd(),
    ],
  }),
) as typeof import("sharp").default;

const DOCS_PUBLIC = resolve(process.cwd(), "../docs/public");
const BASE_URL = process.env.DOCS_DEMO_BASE_URL ?? "http://localhost:3102";
const DIALOG_BASE_URL = process.env.DOCS_DIALOG_BASE_URL ?? "";
const INTERVAL_RUN_HASH_ID =
  process.env.DOCS_DEMO_INTERVAL_RUN_HASH_ID ?? "17988919960039507166";

const DOCS_LOCALES = ["en", "zh"] as const;
const MARKETING_LOCALES = ["en", "zh", "zh-hant", "ja"] as const;
const THEMES = ["light", "dark"] as const;

type DocsLocale = (typeof DOCS_LOCALES)[number];
type MarketingLocale = (typeof MARKETING_LOCALES)[number];
type ThemeMode = (typeof THEMES)[number];

const CLEAN_CAPTURE_CSS = [
  ".tsqd-parent-container",
  "nextjs-portal",
  "[data-nextjs-dialog-overlay]",
  "#__next-build-indicator",
  "[data-sonner-toaster]",
  'body > div > div[role="status"]',
].join(",") + "{display:none!important}*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important}";

async function assertNoRawLocalizedJson(page: Page, relativePath: string) {
  const errorCheck = await page.evaluate(() => {
    const text = document.body?.innerText ?? "";
    if (/500\s*\/\s*(恢复模式|RECOVERY MODE)/i.test(text)) {
      return "500_ERROR_PAGE";
    }
    if (/Demo 暂时无法加载|Demo is temporarily unavailable|Retry Demo|重试 Demo/i.test(text)) {
      return "DEMO_UNAVAILABLE";
    }
    const match = text.match(/\{\s*"(?:zh|en)"\s*:[^}\n]{0,80}/);
    return match ? match[0] : null;
  });
  expect(
    errorCheck,
    `Invalid page content (${errorCheck}) before capturing ${relativePath}`,
  ).toBeNull();
}

async function saveCapture(
  page: Page,
  relativePath: string,
  options?: { width?: number; height?: number },
) {
  const fullPath = resolve(DOCS_PUBLIC, relativePath);
  mkdirSync(dirname(fullPath), { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Wait for any rendered Mapbox/MapLibre canvas tiles to settle before capture.
  const mapCount = await page
    .locator("canvas.mapboxgl-canvas, canvas.maplibregl-canvas")
    .count();
  if (mapCount > 0) {
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(1_200);
  }
  await page.waitForTimeout(250);
  await assertNoRawLocalizedJson(page, relativePath);
  const rawPng = await page.screenshot({
    fullPage: false,
    animations: "disabled",
    style: CLEAN_CAPTURE_CSS,
  });

  const dpr = await page.evaluate(() => window.devicePixelRatio || 1);
  const targetWidth = options?.width ? Math.round(options.width * dpr) : undefined;
  const targetHeight = options?.height ? Math.round(options.height * dpr) : undefined;

  if (relativePath.endsWith(".webp")) {
    let pipeline = sharp(rawPng);
    if (targetWidth && targetHeight) {
      pipeline = pipeline.resize(targetWidth, targetHeight, {
        fit: "cover",
        position: "top",
      });
    }
    await pipeline.webp({ quality: 88 }).toFile(fullPath);
  } else {
    let pipeline = sharp(rawPng);
    if (targetWidth && targetHeight) {
      pipeline = pipeline.resize(targetWidth, targetHeight, {
        fit: "cover",
        position: "top",
      });
    }
    await pipeline.png({ compressionLevel: 9 }).toFile(fullPath);
  }
}

async function applyThemeAndNavigate(
  page: Page,
  urlPath: string,
  theme: ThemeMode,
  options?: {
    viewport?: { width: number; height: number };
    waitForSelector?: string;
    extraWaitMs?: number;
    baseUrl?: string;
  },
) {
  const viewport = options?.viewport ?? { width: 1280, height: 960 };
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date("2027-01-02T10:00:00+08:00"));
  await page.addInitScript((selectedTheme: ThemeMode) => {
    window.localStorage.setItem("theme", selectedTheme);
  }, theme);

  const origin = options?.baseUrl ?? BASE_URL;
  if (!options?.baseUrl) {
    const existingCookies = await page.context().cookies(origin).catch(() => []);
    const hasDemoCookie = existingCookies.some((c) =>
      /demo/i.test(c.name),
    );
    if (!hasDemoCookie) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await page.request
          .post(`${origin}/api/public-demo/session`)
          .catch(() => null);
        if (res && res.ok()) break;
        await page.waitForTimeout(2_000 * (attempt + 1));
      }
    }
  }
  await page.goto(`${origin}${urlPath}`, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });

  await page.evaluate((selectedTheme: ThemeMode) => {
    window.localStorage.setItem("theme", selectedTheme);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(selectedTheme);
    document.documentElement.style.colorScheme = selectedTheme;
  }, theme);

  if (options?.waitForSelector) {
    await page
      .waitForSelector(options.waitForSelector, { timeout: 20_000 })
      .catch(() => {});
  }

  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(options?.extraWaitMs ?? 600);

  // Re-assert theme class in case next-themes hydrated after mount.
  await page.evaluate((selectedTheme: ThemeMode) => {
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(selectedTheme);
    document.documentElement.style.colorScheme = selectedTheme;
  }, theme);
  await page.waitForTimeout(200);
}

async function centerCalendarOnToday(page: Page, locale: string) {
  const todayLabel =
    locale === "zh"
      ? "今天"
      : locale === "zh-hant"
        ? "今天"
        : locale === "ja"
          ? "今日"
          : "Today";
  const btn = page.getByRole("button", { name: todayLabel, exact: true }).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(900);
  }
}

async function waitNoMainSkeleton(page: Page) {
  await page
    .waitForFunction(
      () => {
        const main = document.querySelector("main") ?? document.body;
        const skeletons = main.querySelectorAll(
          '[data-testid*="skeleton"], .animate-pulse',
        );
        return skeletons.length === 0;
      },
      undefined,
      { timeout: 20_000 },
    )
    .catch(() => {});
}

async function waitForPlanTemplateCardsReady(page: Page) {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const main = document.querySelector("main");
          if (!main) return { ok: false, reason: "missing-main" };
          const skeletons = main.querySelectorAll(
            '[data-testid*="skeleton"], .animate-pulse',
          ).length;
          if (skeletons > 0) {
            return { ok: false, reason: `skeletons=${skeletons}` };
          }
          const articles = Array.from(main.querySelectorAll("article"));
          if (articles.length < 3) {
            return { ok: false, reason: `articles=${articles.length}` };
          }
          const cardsReady = articles.every((article) => {
            const title =
              article.querySelector("h2")?.textContent?.trim() ?? "";
            const text = article.textContent?.trim() ?? "";
            const cta = article.querySelector('a[href*="/plans/templates/"]');
            return (
              title.length > 0 &&
              /\d+/.test(text) &&
              Boolean(cta && cta.textContent?.trim())
            );
          });
          if (!cardsReady) {
            return { ok: false, reason: "card-content-incomplete" };
          }
          const hasRecommendedBadge = articles.some((article) =>
            /为你推荐|為你推薦|Recommended|おすすめ/i.test(
              article.textContent ?? "",
            ),
          );
          if (!hasRecommendedBadge) {
            return { ok: false, reason: "waiting-recommendation-badge" };
          }
          const sidebarLinks = document.querySelectorAll(
            'aside a, [data-sidebar="sidebar"] a',
          ).length;
          if (sidebarLinks < 3) {
            return { ok: false, reason: `sidebarLinks=${sidebarLinks}` };
          }
          return { ok: true, reason: "ready" };
        }),
      {
        timeout: 30_000,
        intervals: [250, 500, 1000],
        message:
          "Expected 3 populated plan template cards with recommendation badge, sidebar nav, and 0 skeletons",
      },
    )
    .toEqual({ ok: true, reason: "ready" });
}

test.describe("Group A1: Live Public Demo v2 Docs Web Captures (45 unique sets = 180 WebP)", () => {
  for (const locale of DOCS_LOCALES) {
    const isZh = locale === "zh";
    for (const theme of THEMES) {
      const suffix = theme === "dark" ? "-dark" : "";

      test(`A1-Home & Deep Analytics · ${locale} · ${theme}`, async ({ page }) => {
        // 1. getting-started-home (shared by getting-started-web-home, product-tour-web-home, today-execution-overview)
        await applyThemeAndNavigate(page, `/${locale}`, theme, {
          waitForSelector: '[data-testid="today-advice"]',
          extraWaitMs: 1200,
        });
        await waitNoMainSkeleton(page);
        await saveCapture(page, `docs/daily/${locale}/getting-started-home${suffix}.webp`);

        // 2. today-suggestion-details
        await page.locator('[data-testid="today-advice"]').click();
        await page.waitForSelector('[role="dialog"]', { timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(400);
        await saveCapture(page, `docs/daily/${locale}/today-suggestion-details${suffix}.webp`);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);

        // 3. today-workout-preview (click a planned workout inside This Week on Home, or navigate to calendar workout inspector)
        const homeWorkoutBtn = page
          .locator("main button")
          .filter({ hasText: /Run|Tempo|Easy|Threshold|Swim|Ride|跑|骑|游|间歇|轻松|耐力/ })
          .first();
        let openedHomeWorkout = false;
        if (await homeWorkoutBtn.isVisible().catch(() => false)) {
          await homeWorkoutBtn.scrollIntoViewIfNeeded();
          await homeWorkoutBtn.click();
          await page.waitForTimeout(500);
          openedHomeWorkout = (await page.locator('[role="dialog"]').count()) > 0;
        }
        if (!openedHomeWorkout) {
          // Fallback: open today/upcoming workout structure preview from /calendar
          await applyThemeAndNavigate(page, `/${locale}/calendar`, theme, {
            extraWaitMs: 1200,
          });
          await centerCalendarOnToday(page, locale);
          const calCard = page
            .locator('button[aria-label*="Run"], button[aria-label*="Tempo"], button[aria-label*="Threshold"]')
            .first();
          if (await calCard.count()) {
            await calCard.scrollIntoViewIfNeeded();
            await calCard.click({ force: true });
            await page.waitForTimeout(700);
          }
        }
        await saveCapture(page, `docs/daily/${locale}/today-workout-preview${suffix}.webp`);
        await page.keyboard.press("Escape");

        // 4. dashboard-trend-review (Home scrolled to Current State + Multisport Volume + Zone Distribution)
        await applyThemeAndNavigate(page, `/${locale}`, theme, {
          waitForSelector: '[data-testid="today-advice"]',
          extraWaitMs: 1000,
        });
        await page.evaluate(() => {
          const main = document.querySelector("main");
          if (main) main.scrollTop = 460;
          else window.scrollTo(0, 460);
        });
        await page.waitForTimeout(600);
        await saveCapture(page, `docs/analysis/${locale}/dashboard-trend-review${suffix}.webp`);

        // 5. analysis-hub-tools & pmc-forecast-overview (/?section=pmc)
        await applyThemeAndNavigate(page, `/${locale}/?section=pmc`, theme, {
          extraWaitMs: 1800,
        });
        await waitNoMainSkeleton(page);
        // Select 30d (max range on Overview PMC widget) inside PMC Performance Chart card
        const pmcRangeBtn = page
          .locator("div")
          .filter({ has: page.getByText(/PMC Performance Chart|PMC 综合曲线/) })
          .filter({ has: page.getByRole("button", { name: /^30d$|^90d$/ }) })
          .last()
          .getByRole("button", { name: /^30d$|^90d$/ })
          .first();
        if (await pmcRangeBtn.isVisible().catch(() => false)) {
          await pmcRangeBtn.click();
          await page.waitForTimeout(900);
        }
        await saveCapture(page, `docs/captures/${locale}/analysis-hub-tools${suffix}.webp`);
        await saveCapture(page, `docs/analysis/${locale}/pmc-forecast-overview${suffix}.webp`);

        // 6. pmc-forecast-date (hover right-of-center on PMC canvas to trigger future date tooltip)
        const pmcCanvas = page.locator("main canvas").first();
        if (await pmcCanvas.isVisible().catch(() => false)) {
          const box = await pmcCanvas.boundingBox();
          if (box) {
            await page.mouse.move(box.x + box.width * 0.86, box.y + box.height * 0.45);
            await page.waitForTimeout(500);
          }
        }
        await saveCapture(page, `docs/analysis/${locale}/pmc-forecast-date${suffix}.webp`);

        // 7. pmc-forecast-unavailable (switch to YTD / hover far right edge)
        const btnYtd = page.getByRole("button", { name: "YTD", exact: true }).first();
        if (await btnYtd.isVisible().catch(() => false)) {
          await btnYtd.click();
          await page.waitForTimeout(800);
        }
        if (await pmcCanvas.isVisible().catch(() => false)) {
          const box = await pmcCanvas.boundingBox();
          if (box) {
            await page.mouse.move(box.x + box.width * 0.96, box.y + box.height * 0.45);
            await page.waitForTimeout(500);
          }
        }
        await saveCapture(page, `docs/analysis/${locale}/pmc-forecast-unavailable${suffix}.webp`);

        // 8. power-analysis-tabs (/?section=power&sport=CYCLING)
        await applyThemeAndNavigate(
          page,
          `/${locale}/?section=power&sport=CYCLING`,
          theme,
          { extraWaitMs: 2000 },
        );
        await waitNoMainSkeleton(page);
        await saveCapture(page, `docs/captures/${locale}/power-analysis-tabs${suffix}.webp`);

        // 9. effective-vo2max-trend (AI Coach fitness assessment & VO2max / 90d pace curve — /dashboard/fitness-metric retired)
        await applyThemeAndNavigate(
          page,
          `/${locale}/ai-coach?sid=demo-fitness-assessment`,
          theme,
          { extraWaitMs: 1800 },
        );
        await waitNoMainSkeleton(page);
        await expect(
          page.locator("main").getByText(/VO2max|VO₂\s*Max|最大摄氧量/i).first(),
        ).toBeVisible({ timeout: 15_000 });
        await saveCapture(page, `docs/analysis/${locale}/effective-vo2max-trend${suffix}.webp`);
      });

      test(`A1-Calendar, Editors & Coach Side Panel · ${locale} · ${theme}`, async ({ page }) => {
        await applyThemeAndNavigate(page, `/${locale}/calendar`, theme, {
          extraWaitMs: 1600,
        });
        await centerCalendarOnToday(page, locale);
        await waitNoMainSkeleton(page);
        await expect(
          page
            .locator("main button:visible")
            .filter({
              hasText: isZh
                ? /赛前完整休息日|周末短途出行/
                : /Planned full rest|Short weekend trip/i,
            })
            .first(),
        ).toBeVisible({ timeout: 15_000 });

        // 10. calendar-plan-actual
        await saveCapture(page, `docs/daily/${locale}/calendar-plan-actual${suffix}.webp`);

        // 11. primary-plan-lifecycle-flow (showing published workouts + AI working draft together)
        await saveCapture(page, `docs/captures/${locale}/primary-plan-lifecycle-flow${suffix}.webp`);

        // 12. calendar-activity-details (click a completed activity card to open CalendarActivityInspector)
        const dismissOverlays = async () => {
          for (let i = 0; i < 3; i++) {
            await page.keyboard.press("Escape");
            await page.waitForTimeout(200);
          }
        };

        const completedCard = page
          .locator("main button")
          .filter({
            hasText:
              /Threshold Cruise Intervals|Easy Aerobic Base Run|Riverside Progressive Long Run|Sweet-Spot & Threshold Power Ride|Aerobic Base Run|Easy Recovery Jog|Key Threshold Session|Progressive Long Run|10K Tune-up|Easy Shakeout|阈值巡航间歇|轻松有氧基础跑|滨江渐进长距离|甜区与阈值功率骑行/i,
          })
          .first();
        if (await completedCard.count()) {
          await completedCard.click({ force: true }).catch(() => {});
          await page.waitForTimeout(700);
        }
        await saveCapture(page, `docs/daily/${locale}/calendar-activity-details${suffix}.webp`);
        await dismissOverlays();

        // 13. primary-plan-calendar-execution (click a primary plan workout card to open workout inspector)
        const plannedCard = page
          .locator("main button[aria-label]")
          .filter({ hasText: /Tempo|Threshold|Long Run|Aerobic|Intervals/i })
          .first();
        if (await plannedCard.count()) {
          await plannedCard.click({ force: true }).catch(() => {});
          await page.waitForTimeout(700);
        }
        await saveCapture(page, `docs/captures/${locale}/primary-plan-calendar-execution${suffix}.webp`);
        await dismissOverlays();

        // Re-center calendar on today week before triggering T+1 (2027-01-03) menu
        await centerCalendarOnToday(page, locale);
        const add15 = page
          .locator(
            isZh
              ? 'button[aria-label="添加到 2027-01-03"]'
              : 'button[aria-label="Add to 2027-01-03"]',
          )
          .first();

        // 14. calendar-add-workout-entry & 15. calendar-adjustment-entry
        if (await add15.count()) {
          await add15.click({ force: true });
          await page.waitForTimeout(500);
        }
        await saveCapture(page, `docs/captures/${locale}/calendar-add-workout-entry${suffix}.webp`);
        await saveCapture(page, `docs/daily/${locale}/calendar-adjustment-entry${suffix}.webp`);

        // 16. manual-workout-editor (click Add workout inside menu)
        const addWorkoutItem = page
          .getByRole("menuitem", { name: isZh ? /添加训练|新建训练|创建训练/ : /Add workout/i })
          .first();
        if (await addWorkoutItem.isVisible().catch(() => false)) {
          await addWorkoutItem.click();
          await page.waitForTimeout(900);
        }
        await saveCapture(page, `docs/captures/${locale}/manual-workout-editor${suffix}.webp`);

        // 17. strength-workout-builder (switch to Strength training inside modal)
        const strengthBtn = page
          .locator('[role="dialog"] button')
          .filter({ hasText: isZh ? /力量训练/ : /Strength training/i })
          .first();
        if (await strengthBtn.isVisible().catch(() => false)) {
          await strengthBtn.click();
          await page.waitForTimeout(700);
        }
        await saveCapture(page, `docs/captures/${locale}/strength-workout-builder${suffix}.webp`);

        // 18. strength-dsl-rules-input (switch to DSL text tab inside Strength modal)
        const dslBtn = page
          .locator('[role="dialog"] button, [role="dialog"] [role="tab"]')
          .filter({ hasText: isZh ? /DSL|规则/i : /DSL text|Rules/i })
          .first();
        if (await dslBtn.isVisible().catch(() => false)) {
          await dslBtn.click();
          await page.waitForTimeout(500);
          const textarea = page.locator('[role="dialog"] textarea').first();
          if (await textarea.isVisible().catch(() => false)) {
            const sampleDsl = isZh
              ? "杠铃深蹲\n- 热身 1x8 @ 40kg 休90s\n- 正式 3x5 @ 70kg RIR2 休150s\n\n罗马尼亚硬拉\n- 正式 3x8 @ 55kg RIR2 休120s"
              : "Barbell Back Squat\n- Warmup 1x8 @ 40kg rest 90s\n- Work 3x5 @ 70kg RIR2 rest 150s\n\nRomanian Deadlift\n- Work 3x8 @ 55kg RIR2 rest 120s";
            await textarea.fill(sampleDsl);
            await page.waitForTimeout(500);
          }
        }
        await saveCapture(page, `docs/captures/${locale}/strength-dsl-rules-input${suffix}.webp`);
        await dismissOverlays();

        // 19. calendar-day-markers (open Rest Day marker dialog from Add menu -> Rest Day)
        if (await add15.count()) {
          await add15.click({ force: true });
          await page.waitForTimeout(400);
          const restMenuItem = page
            .getByRole("menuitem", { name: isZh ? /休息日/ : /Rest Day/i })
            .first();
          if (await restMenuItem.isVisible().catch(() => false)) {
            await restMenuItem.click();
            await page.waitForTimeout(700);
          }
        }
        await saveCapture(page, `docs/daily/${locale}/calendar-day-markers${suffix}.webp`);
        await dismissOverlays();

        // 20. coach-side-panel-calendar-sync & calendar-adjustment-draft
        const askCoachBtn = page
          .getByRole("button", {
            name: isZh ? /问 Trainingload AI|AI 教练/ : /Ask Trainingload AI/i,
          })
          .first();
        if (await askCoachBtn.isVisible().catch(() => false)) {
          await askCoachBtn.click();
          await page.waitForTimeout(1400);
        }
        // Switch side panel to demo-taper-planning if history toggle exists, else keep active session with pending bar
        const pendingBarBtn = page
          .locator("aside, [data-coach-side-panel]")
          .getByRole("button", { name: isZh ? /待确认变更/ : /Pending changes/i })
          .first();
        if (await pendingBarBtn.isVisible().catch(() => false)) {
          await pendingBarBtn.click();
          await page.waitForTimeout(600);
        }
        await saveCapture(page, `docs/captures/${locale}/coach-side-panel-calendar-sync${suffix}.webp`);
        await saveCapture(page, `docs/daily/${locale}/calendar-adjustment-draft${suffix}.webp`);
      });

      test(`A1-AI Coach Full Page · ${locale} · ${theme}`, async ({ page }) => {
        // 21. ai-coach-contextual-review (demo-week-review with PMC + HR Zones rich cards)
        await applyThemeAndNavigate(
          page,
          `/${locale}/ai-coach?sid=demo-week-review`,
          theme,
          { extraWaitMs: 1800 },
        );
        await waitNoMainSkeleton(page);
        await saveCapture(page, `docs/captures/${locale}/ai-coach-contextual-review${suffix}.webp`);

        // 22. coach-pending-changes-grouped (featured demo-preconfirm-recovery-swap with expanded CoachPendingChangesBar + REST conflict)
        await applyThemeAndNavigate(
          page,
          `/${locale}/ai-coach?sid=demo-preconfirm-recovery-swap`,
          theme,
          { extraWaitMs: 1800 },
        );
        await waitNoMainSkeleton(page);
        const pendingBtn = page
          .getByRole("button", { name: isZh ? /待确认变更/ : /Pending changes/i })
          .first();
        if (await pendingBtn.isVisible().catch(() => false)) {
          await pendingBtn.click();
          await page.waitForTimeout(600);
        }
        await saveCapture(page, `docs/captures/${locale}/coach-pending-changes-grouped${suffix}.webp`);
        if (await pendingBtn.isVisible().catch(() => false)) {
          await pendingBtn.click();
          await page.waitForTimeout(300);
        }

        // 23. coach-preview-panel-split (open right CoachPreviewPanel via Calendar button in header)
        const previewCalBtn = page
          .getByRole("button", { name: isZh ? "日历" : "Calendar", exact: true })
          .first();
        if (await previewCalBtn.isVisible().catch(() => false)) {
          await previewCalBtn.click();
          await page.waitForTimeout(1000);
        }
        await saveCapture(page, `docs/captures/${locale}/coach-preview-panel-split${suffix}.webp`);

        // 24. ai-adjustment-confirmation (demo-taper-planning with expanded grouped pending bar)
        await applyThemeAndNavigate(
          page,
          `/${locale}/ai-coach?sid=demo-taper-planning`,
          theme,
          { extraWaitMs: 1600 },
        );
        const pendingBtn2 = page
          .getByRole("button", { name: isZh ? /待确认变更/ : /Pending changes/i })
          .first();
        if (await pendingBtn2.isVisible().catch(() => false)) {
          await pendingBtn2.click();
          await page.waitForTimeout(600);
        }
        await saveCapture(page, `docs/captures/${locale}/ai-adjustment-confirmation${suffix}.webp`);
      });

      test(`A1-Activities, Detail & History Insights · ${locale} · ${theme}`, async ({ page }) => {
        // 25 & 26. activities-feed-review & activity-upload-location
        await applyThemeAndNavigate(page, `/${locale}/activities`, theme, {
          extraWaitMs: 1800,
        });
        await waitNoMainSkeleton(page);
        await expect
          .poll(
            async () =>
              page.evaluate(() => {
                const main = document.querySelector("main");
                const text = main?.innerText ?? "";
                if (/DEV ·|卡闻马拉松/.test(text)) return "dev-fixture";
                if (/No activity data yet|暂无活动数据/.test(text)) return "empty";
                const links = Array.from(
                  main?.querySelectorAll('a[href*="/activities/"]') ?? [],
                ).filter((el) => {
                  const href = el.getAttribute("href") ?? "";
                  return !href.includes("/stats") && !href.includes("/search");
                }).length;
                return links >= 3 ? "ready" : `links=${links}`;
              }),
            {
              timeout: 20_000,
              message: "Expected >= 3 real activities and no DEV fixture cards on /activities",
            },
          )
          .toBe("ready");
        await page.waitForTimeout(800);
        await saveCapture(page, `docs/captures/${locale}/activities-feed-review${suffix}.webp`);
        await saveCapture(page, `docs/daily/${locale}/activity-upload-location${suffix}.webp`);

        // 27. activity-detail-review (1280x1200)
        await applyThemeAndNavigate(
          page,
          `/${locale}/activities/${INTERVAL_RUN_HASH_ID}`,
          theme,
          { viewport: { width: 1280, height: 1200 }, extraWaitMs: 2200 },
        );
        await waitNoMainSkeleton(page);
        await saveCapture(page, `docs/activities/${locale}/activity-detail-review${suffix}.webp`, {
          width: 1280,
          height: 1200,
        });

        // 28. activity-timeline-full (1280x1200)
        await applyThemeAndNavigate(
          page,
          `/${locale}/activities/${INTERVAL_RUN_HASH_ID}?section=timeline`,
          theme,
          { viewport: { width: 1280, height: 1200 }, extraWaitMs: 2400 },
        );
        await waitNoMainSkeleton(page);
        await saveCapture(page, `docs/activities/${locale}/activity-timeline-full${suffix}.webp`, {
          width: 1280,
          height: 1200,
        });

        // 29. activity-timeline-selection (1280x1200, click Lap 1)
        const lap1Btn = page
          .locator("main button")
          .filter({ hasText: /Lap 1|第\s*1\s*圈|0:00/ })
          .first();
        if (await lap1Btn.isVisible().catch(() => false)) {
          await lap1Btn.scrollIntoViewIfNeeded();
          await lap1Btn.click();
          await page.waitForTimeout(700);
        }
        await saveCapture(
          page,
          `docs/activities/${locale}/activity-timeline-selection${suffix}.webp`,
          { width: 1280, height: 1200 },
        );

        // 30. activity-stats-year
        await applyThemeAndNavigate(page, `/${locale}/activities/stats`, theme, {
          extraWaitMs: 1600,
        });
        await waitNoMainSkeleton(page);
        await saveCapture(page, `docs/captures/${locale}/activity-stats-year${suffix}.webp`);

        // 31. best-distance-records (10km selected)
        await applyThemeAndNavigate(page, `/${locale}/pace/best-distance`, theme, {
          extraWaitMs: 1500,
        });
        const btn10k = page.getByRole("button", { name: /^10\s*km$/i }).first();
        if (await btn10k.isVisible().catch(() => false)) {
          await btn10k.click();
          await page.waitForTimeout(700);
        }
        await saveCapture(page, `docs/captures/${locale}/best-distance-records${suffix}.webp`);

        // 32. activity-history-map
        await applyThemeAndNavigate(page, `/${locale}/map`, theme, {
          extraWaitMs: 2200,
        });
        await saveCapture(page, `docs/captures/${locale}/activity-history-map${suffix}.webp`);
      });

      test(`A1-Account, Templates, Health, Library, Memory, Privacy, Usage, Competitions, Notifications · ${locale} · ${theme}`, async ({
        page,
      }) => {
        // 33. competition-event-details
        await applyThemeAndNavigate(page, `/${locale}/competitions`, theme, {
          extraWaitMs: 1400,
        });
        await saveCapture(page, `docs/captures/${locale}/competition-event-details${suffix}.webp`);

        // 34. account-security-status
        await applyThemeAndNavigate(page, `/${locale}/account`, theme, {
          waitForSelector: "#profile",
          extraWaitMs: 1400,
        });
        await saveCapture(page, `docs/captures/${locale}/account-security-status${suffix}.webp`);

        // 35. profile-thresholds-calibration (#zones / thresholds / auto-update)
        const profileSec = page.locator("#profile").first();
        if (await profileSec.isVisible().catch(() => false)) {
          await profileSec.scrollIntoViewIfNeeded();
          await page.waitForTimeout(600);
        }
        await saveCapture(
          page,
          `docs/captures/${locale}/profile-thresholds-calibration${suffix}.webp`,
        );

        // 36. integrations-connections (#third-party-connections)
        const tpSec = page.locator("#third-party-connections").first();
        if (await tpSec.count()) {
          await tpSec.scrollIntoViewIfNeeded();
          await page.waitForTimeout(700);
        }
        await saveCapture(page, `docs/captures/${locale}/integrations-connections${suffix}.webp`);

        // 37. ai-usage-ledger
        await applyThemeAndNavigate(page, `/${locale}/usage`, theme, {
          extraWaitMs: 1500,
        });
        await saveCapture(page, `docs/captures/${locale}/ai-usage-ledger${suffix}.webp`);

        // 38. plan-templates-lightweight-import
        await applyThemeAndNavigate(
          page,
          `/${locale}/plans/templates/half-marathon`,
          theme,
          { waitForSelector: "main article h2", extraWaitMs: 600 },
        );
        await waitForPlanTemplateCardsReady(page);
        await saveCapture(
          page,
          `docs/captures/${locale}/plan-templates-lightweight-import${suffix}.webp`,
        );

        // 39. health-records-overview (AI Coach recovery & 7-day sleep stages / HRV card — /health retired)
        await applyThemeAndNavigate(
          page,
          `/${locale}/ai-coach?sid=demo-sleep-recovery`,
          theme,
          { extraWaitMs: 1800 },
        );
        await waitNoMainSkeleton(page);
        await expect(
          page.locator("main").getByText(/HRV|睡眠|Sleep/i).first(),
        ).toBeVisible({ timeout: 15_000 });
        await saveCapture(page, `docs/captures/${locale}/health-records-overview${suffix}.webp`);

        // 40. exercise-library-web
        await applyThemeAndNavigate(page, `/${locale}/exercise-library`, theme, {
          extraWaitMs: 1400,
        });
        await saveCapture(page, `docs/captures/${locale}/exercise-library-web${suffix}.webp`);

        // 41. athlete-memory-doc
        await applyThemeAndNavigate(
          page,
          `/${locale}/account/athlete-memory`,
          theme,
          { extraWaitMs: 1400 },
        );
        await saveCapture(page, `docs/captures/${locale}/athlete-memory-doc${suffix}.webp`);

        // 42. privacy-ai-consent
        await applyThemeAndNavigate(
          page,
          `/${locale}/account/privacy-ai`,
          theme,
          { extraWaitMs: 1200 },
        );
        await saveCapture(page, `docs/captures/${locale}/privacy-ai-consent${suffix}.webp`);

        // 43. notifications-inbox-web (Item 227 borderless card + compact tabs + >= 2 real notifications)
        await applyThemeAndNavigate(page, `/${locale}/notifications`, theme, {
          extraWaitMs: 1400,
        });
        await waitNoMainSkeleton(page);
        const unreadRows = page.locator('main ul[role="list"] li button');
        await expect
          .poll(async () => unreadRows.count(), {
            timeout: 15_000,
            message: "Expected at least 2 unread notifications in Public Demo v2",
          })
          .toBeGreaterThanOrEqual(2);
        const allTab = page
          .getByRole("tab", { name: isZh ? /^全部$/ : /^All$/i })
          .first();
        if (await allTab.isVisible().catch(() => false)) {
          await allTab.click();
          await expect
            .poll(async () => unreadRows.count(), {
              timeout: 10_000,
              message: "Expected at least 4 notifications in All tab",
            })
            .toBeGreaterThanOrEqual(4);
          await page.waitForTimeout(300);
        }
        await saveCapture(page, `docs/captures/${locale}/notifications-inbox-web${suffix}.webp`);
      });
    }
  }
});

test.describe("Group B: Marketing Home & 5K/10K/Half-Marathon/Marathon Web PNGs (88 PNG)", () => {
  const viewport = { width: 1440, height: 960 };

  for (const locale of MARKETING_LOCALES) {
    for (const theme of THEMES) {
      const suffix = theme === "dark" ? "-dark" : "";

      test(`B-Marketing · ${locale} · ${theme}`, async ({ page }) => {
        // 5k-training-plan/web-home
        await applyThemeAndNavigate(page, `/${locale}`, theme, {
          viewport,
          waitForSelector: '[data-testid="today-advice"]',
          extraWaitMs: 1200,
        });
        await waitNoMainSkeleton(page);
        await saveCapture(
          page,
          `5k-training-plan/web-home${suffix}-v2-${locale}.png`,
          viewport,
        );

        // 5k-training-plan/web-analysis (/?section=pmc)
        await applyThemeAndNavigate(page, `/${locale}/?section=pmc`, theme, {
          viewport,
          extraWaitMs: 1800,
        });
        await waitNoMainSkeleton(page);
        const btn90d = page
          .locator("div")
          .filter({ has: page.getByText(/PMC Performance Chart|PMC 综合曲线|PMC パフォーマンス|PMC 綜合曲線/) })
          .filter({ has: page.getByRole("button", { name: /^30d$|^90d$/ }) })
          .last()
          .getByRole("button", { name: /^30d$|^90d$/ })
          .first();
        if (await btn90d.isVisible().catch(() => false)) {
          await btn90d.click();
          await page.waitForTimeout(900);
        }
        await saveCapture(
          page,
          `5k-training-plan/web-analysis${suffix}-v2-${locale}.png`,
          viewport,
        );

        // 5k-training-plan/web-coach
        await applyThemeAndNavigate(
          page,
          `/${locale}/ai-coach?sid=demo-week-review`,
          theme,
          { viewport, extraWaitMs: 1600 },
        );
        await waitNoMainSkeleton(page);
        await saveCapture(
          page,
          `5k-training-plan/web-coach${suffix}-v2-${locale}.png`,
          viewport,
        );

        // web-calendar for 5k, 10k, half-marathon, marathon
        await applyThemeAndNavigate(page, `/${locale}/calendar`, theme, {
          viewport,
          extraWaitMs: 1500,
        });
        await centerCalendarOnToday(page, locale);
        await waitNoMainSkeleton(page);
        for (const dir of [
          "5k-training-plan",
          "10k-training-plan",
          "half-marathon-training-plan",
          "marathon-training-plan",
        ]) {
          await saveCapture(
            page,
            `${dir}/web-calendar${suffix}-v2-${locale}.png`,
            viewport,
          );
        }

        // web-plan for each distance template
        const templates: ReadonlyArray<{ dir: string; slug: string }> = [
          { dir: "5k-training-plan", slug: "5k" },
          { dir: "10k-training-plan", slug: "10k" },
          { dir: "half-marathon-training-plan", slug: "half-marathon" },
          { dir: "marathon-training-plan", slug: "marathon" },
        ];
        for (const tpl of templates) {
          await applyThemeAndNavigate(
            page,
            `/${locale}/plans/templates/${tpl.slug}`,
            theme,
            { viewport, waitForSelector: "main article h2", extraWaitMs: 600 },
          );
          await waitForPlanTemplateCardsReady(page);
          await saveCapture(
            page,
            `${tpl.dir}/web-plan${suffix}-v2-${locale}.png`,
            viewport,
          );
        }
      });
    }
  }
});

test.describe("Group C & D: Calculators (5 WebP) + README / Desktop / Blog (9 PNG)", () => {
  test("C-CSS Calculator Web Dark (4 locales, 1200x960)", async ({ page }) => {
    const viewport = { width: 1200, height: 960 };
    for (const locale of MARKETING_LOCALES) {
      await applyThemeAndNavigate(page, `/${locale}/calendar`, "dark", {
        viewport,
        extraWaitMs: 1400,
      });
      await centerCalendarOnToday(page, locale);
      // Open a swim workout inspector if visible; else scroll slightly earlier to find swim card
      const swimBtn = page
        .locator('main button[aria-label*="Swim"], main button[aria-label*="CSS"], main button')
        .filter({ hasText: /Swim|CSS|25m Pool|游泳/i })
        .first();
      if (await swimBtn.count()) {
        await swimBtn.scrollIntoViewIfNeeded();
        await swimBtn.click({ force: true });
        await page.waitForTimeout(700);
      }
      await saveCapture(
        page,
        `css-calculator/web-plan-dark-${locale}.webp`,
        viewport,
      );
    }
  });

  test("C-FTP Calculator Web PMC + D-Blog PMC Demo", async ({ page }) => {
    const viewport = { width: 1280, height: 960 };
    // ftp-calculator/web-pmc.webp (en dark 1280x960)
    await applyThemeAndNavigate(page, "/en/?section=pmc", "dark", {
      viewport,
      extraWaitMs: 1800,
    });
    const btn90dDark = page
      .locator("div")
      .filter({ has: page.getByText(/PMC Performance Chart|PMC 综合曲线/) })
      .filter({ has: page.getByRole("button", { name: /^30d$|^90d$/ }) })
      .last()
      .getByRole("button", { name: /^30d$|^90d$/ })
      .first();
    if (await btn90dDark.isVisible().catch(() => false)) {
      await btn90dDark.click();
      await page.waitForTimeout(900);
    }
    await saveCapture(page, "ftp-calculator/web-pmc.webp", viewport);

    // blog/ctl-atl-tsb/pmc-demo.png (en light 1280x960)
    await applyThemeAndNavigate(page, "/en/?section=pmc", "light", {
      viewport,
      extraWaitMs: 1800,
    });
    const btn90dLight = page
      .locator("div")
      .filter({ has: page.getByText(/PMC Performance Chart|PMC 综合曲线/) })
      .filter({ has: page.getByRole("button", { name: /^30d$|^90d$/ }) })
      .last()
      .getByRole("button", { name: /^30d$|^90d$/ })
      .first();
    if (await btn90dLight.isVisible().catch(() => false)) {
      await btn90dLight.click();
      await page.waitForTimeout(900);
    }
    await saveCapture(page, "blog/ctl-atl-tsb/pmc-demo.png", viewport);
  });

  test("D-README Dark Web (6 PNG) & Desktop Light Calendar (2 PNG)", async ({ page }) => {
    const viewport = { width: 1440, height: 960 };
    for (const locale of DOCS_LOCALES) {
      // readme/web-home-dark-v2-{loc}.png
      await applyThemeAndNavigate(page, `/${locale}`, "dark", {
        viewport,
        waitForSelector: '[data-testid="today-advice"]',
        extraWaitMs: 1200,
      });
      await waitNoMainSkeleton(page);
      await saveCapture(page, `readme/web-home-dark-v2-${locale}.png`, viewport);

      // readme/web-calendar-dark-v2-{loc}.png
      await applyThemeAndNavigate(page, `/${locale}/calendar`, "dark", {
        viewport,
        extraWaitMs: 1400,
      });
      await centerCalendarOnToday(page, locale);
      await waitNoMainSkeleton(page);
      await saveCapture(
        page,
        `readme/web-calendar-dark-v2-${locale}.png`,
        viewport,
      );

      // readme/web-coach-dark-v2-{loc}.png (featured pre-commit recovery swap + PMC/ActivityDayView)
      await applyThemeAndNavigate(
        page,
        `/${locale}/ai-coach?sid=demo-preconfirm-recovery-swap`,
        "dark",
        { viewport, extraWaitMs: 1800 },
      );
      await waitNoMainSkeleton(page);
      const readmePendingBtn = page
        .getByRole("button", { name: locale === "zh" ? /待确认变更/ : /Pending changes/i })
        .first();
      if (await readmePendingBtn.isVisible().catch(() => false)) {
        await readmePendingBtn.click();
        await page.waitForTimeout(500);
      }
      await saveCapture(
        page,
        `readme/web-coach-dark-v2-${locale}.png`,
        viewport,
      );

      // readme/desktop-calendar-{loc}.png (light, clean desktop calendar)
      await applyThemeAndNavigate(page, `/${locale}/calendar`, "light", {
        viewport,
        extraWaitMs: 1400,
      });
      await centerCalendarOnToday(page, locale);
      await waitNoMainSkeleton(page);
      await saveCapture(page, `readme/desktop-calendar-${locale}.png`, viewport);
    }
  });
});

if (DIALOG_BASE_URL) {
  test.describe("Group A2: Interactive Modal Dialogs (6 sets = 24 WebP, synthetic fixture auth)", () => {
    let cachedDemoToken: string | null = null;

    async function installDialogMocks(page: Page) {
      const apiOrigin =
        process.env.DOCS_DEMO_API_URL ?? "http://127.0.0.1:3101";
      if (!cachedDemoToken) {
        const demoRes = await fetch(`${apiOrigin}/demo/session`, {
          method: "POST",
        });
        const demoJson = (await demoRes.json()) as {
          data: { token: string };
        };
        cachedDemoToken = demoJson.data.token;
      }
      const demoToken = cachedDemoToken;

      const customCookie = process.env.DOCS_DIALOG_SESSION_COOKIE?.trim();
      const [cookieName, cookieValue] = customCookie
        ? [
            customCookie.slice(0, customCookie.indexOf("=")),
            customCookie.slice(customCookie.indexOf("=") + 1),
          ]
        : ["better-auth.session_token", "docs-capture-synthetic-session"];

      await page.context().addCookies([
        {
          name: cookieName,
          value: cookieValue,
          domain: new URL(DIALOG_BASE_URL).hostname,
          path: "/",
          sameSite: "Lax",
        },
      ]);

      await page.route("**/api/proxy/**", async (route) => {
        const req = route.request();
        const parsed = new URL(req.url());
        const upstreamPath = parsed.pathname.replace(/^\/api\/proxy/, "") + parsed.search;
        const json = (body: unknown, status = 200) =>
          route.fulfill({
            status,
            contentType: "application/json",
            body: JSON.stringify(body),
          });

        if (upstreamPath.startsWith("/auth/get-session")) {
          return json({
            session: {
              id: "docs-capture-session",
              userId: "demo_guest",
              expiresAt: "2028-01-01T00:00:00.000Z",
            },
            user: {
              id: "demo_guest",
              name: "Trainingload Demo",
              email: "athlete@demo.trainingload.ai",
              emailVerified: true,
            },
          });
        }
        if (upstreamPath.startsWith("/garmin") && upstreamPath.includes("status")) {
          return json({
            code: 200,
            data: {
              enabled: true,
              connected: false,
              regions: { international: true, china: true },
              trainingEnabled: true,
              automaticPlanSync: true,
              settings: {
                importActivitiesAutomatically: true,
                importWellness: true,
                exportPlannedWorkouts: true,
                importPlannedWorkouts: false,
                automaticPlanSync: true,
              },
            },
          });
        }
        if (upstreamPath.startsWith("/strava") && upstreamPath.includes("status")) {
          return json({
            code: 200,
            data: {
              connected: false,
              oauthEnabled: true,
              importActivitiesAutomatically: true,
              initialHistorySyncDays: 60,
            },
          });
        }
        if (upstreamPath.startsWith("/intervals-icu") && upstreamPath.includes("status")) {
          return json({
            code: 200,
            data: {
              connected: false,
              oauthEnabled: true,
              apiKeyEnabled: true,
              syncActivities: true,
              syncPlannedWorkouts: true,
              exportPlannedWorkouts: true,
            },
          });
        }

        if (req.method() !== "GET" && req.method() !== "HEAD") {
          return json({ code: 200, data: {} });
        }

        // Proxy all other read requests directly to live Public Demo v2 backend on 3101.
        try {
          const upstream = await fetch(`${apiOrigin}${upstreamPath}`, {
            method: req.method(),
            headers: {
              "x-public-demo-token": demoToken,
              accept: req.headers()["accept"] ?? "application/json",
              ...(req.headers()["content-type"]
                ? { "content-type": req.headers()["content-type"] }
                : {}),
              ...(req.headers()["x-lang"]
                ? { "x-lang": req.headers()["x-lang"] }
                : {}),
            },
          });
          const bodyBuf = Buffer.from(await upstream.arrayBuffer());
          return route.fulfill({
            status: upstream.status,
            contentType:
              upstream.headers.get("content-type") ?? "application/json",
            body: bodyBuf,
          });
        } catch {
          return json({ code: 200, data: {} });
        }
      });
    }

    for (const locale of DOCS_LOCALES) {
      const isZh = locale === "zh";
      for (const theme of THEMES) {
        const suffix = theme === "dark" ? "-dark" : "";

        test(`A2-Upload & Third-Party Dialogs · ${locale} · ${theme}`, async ({ page }) => {
          await installDialogMocks(page);

          // 1. activity-import-entry (/activities with Upload Dialog open)
          await applyThemeAndNavigate(page, `/${locale}/activities`, theme, {
            baseUrl: DIALOG_BASE_URL,
            extraWaitMs: 1200,
          });
          const uploadBtn = page
            .getByRole("button", {
              name: isZh ? /选择活动文件|上传活动文件|导入/ : /Choose activity files|Upload/i,
            })
            .first();
          if (await uploadBtn.isVisible().catch(() => false)) {
            await uploadBtn.click();
            await page.waitForSelector('[role="dialog"]', { timeout: 8_000 }).catch(() => {});
            await page.waitForTimeout(500);
          }
          await saveCapture(page, `docs/daily/${locale}/activity-import-entry${suffix}.webp`);
          await page.keyboard.press("Escape");

          // Navigate to /account for Strava, Intervals.icu, Garmin OAuth, Garmin File Import, Workout Sync Settings
          await applyThemeAndNavigate(page, `/${locale}/account`, theme, {
            baseUrl: DIALOG_BASE_URL,
            waitForSelector: "#third-party-connections",
            extraWaitMs: 1200,
          });
          await page.locator("#third-party-connections").scrollIntoViewIfNeeded();
          await page.waitForTimeout(600);

          // 2. strava-oauth-settings
          const stravaBtn = page
            .locator("#third-party-connections button")
            .filter({ hasText: /Strava/i })
            .first();
          await expect(stravaBtn).toBeEnabled({ timeout: 10_000 });
          await stravaBtn.click();
          await page.waitForSelector('[role="dialog"]', { timeout: 10_000 });
          await page.waitForTimeout(500);
          await saveCapture(page, `docs/captures/${locale}/strava-oauth-settings${suffix}.webp`);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(300);

          // 3. intervals-icu-auth-methods
          const intervalsBtn = page
            .locator("#third-party-connections button")
            .filter({ hasText: /Intervals\.icu/i })
            .first();
          await intervalsBtn.click();
          await page.waitForSelector('[role="dialog"]', { timeout: 10_000 });
          await page.waitForTimeout(400);
          const apiKeyTab = page
            .locator('[role="dialog"] [role="tab"], [role="dialog"] button')
            .filter({ hasText: /API Key/i })
            .first();
          if (await apiKeyTab.isVisible().catch(() => false)) {
            await apiKeyTab.click();
            await page.waitForTimeout(400);
          }
          await saveCapture(page, `docs/captures/${locale}/intervals-icu-auth-methods${suffix}.webp`);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(300);

          // 4. garmin-oauth-settings & third-party-workout-sync-settings
          const garminBtn = page
            .locator("#third-party-connections button")
            .filter({ hasText: isZh ? /^连接 Garmin$|^管理 Garmin$/ : /^Connect Garmin$|^Manage Garmin$/ })
            .first();
          await garminBtn.click();
          await page.waitForSelector('[role="dialog"]', { timeout: 10_000 });
          await page.waitForTimeout(500);
          await saveCapture(page, `docs/captures/${locale}/garmin-oauth-settings${suffix}.webp`);
          await saveCapture(
            page,
            `docs/captures/${locale}/third-party-workout-sync-settings${suffix}.webp`,
          );

          // 5. garmin-history-import (switch to File Import tab inside Garmin dialog)
          const fileImportTab = page
            .locator('[role="dialog"] [role="tab"]')
            .filter({ hasText: isZh ? /文件导入|历史导入/ : /File Import|Import/i })
            .first();
          if (await fileImportTab.isVisible().catch(() => false)) {
            await fileImportTab.click();
            await page.waitForTimeout(500);
          }
          await saveCapture(page, `docs/captures/${locale}/garmin-history-import${suffix}.webp`);
          await page.keyboard.press("Escape");
        });
      }
    }
  });
}

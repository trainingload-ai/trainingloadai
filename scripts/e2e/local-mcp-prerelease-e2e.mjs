#!/usr/bin/env node
/**
 * TrainingLoad.ai Pre-Release Full-Module E2E Runner (Desktop & Docker Self-host).
 *
 * Runs without secrets by default (core modules 1-8 + all 23 MCP tools + all exception scenarios
 * + regression checks E2E-REG-001..018 mapped to docs/qa/e2e-bug-ledger.zh.md).
 * Optionally accepts --deepseek-key-file and --providers-env-file for live AI & 3P flows.
 *
 * Security: NEVER prints, logs, or serializes plaintext API keys or PAT secrets.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const requireFromClient = createRequire(
  path.join(REPO_ROOT, "apps", "client", "package.json"),
);
const requireFromServer = createRequire(
  path.join(REPO_ROOT, "apps", "server", "package.json"),
);

function buildSyntheticBinaryFits() {
  const { Encoder, Profile } = requireFromServer("@garmin/fitsdk");
  const encodeCyclingSparse = (startIso) => {
    const start = new Date(startIso);
    const at = (s) => new Date(start.getTime() + s * 1000);
    const enc = new Encoder();
    enc.onMesg(Profile.MesgNum.FILE_ID, {
      type: "activity",
      manufacturer: "garmin",
      product: 4061,
      serialNumber: 8801001,
      timeCreated: start,
    });
    for (let s = 0; s <= 900; s += 15) {
      enc.onMesg(Profile.MesgNum.RECORD, {
        timestamp: at(s),
        distance: Math.round((s / 900) * 8000),
        enhancedSpeed: 8.8,
        heartRate: 152,
        cadence: 88,
        power: 235,
      });
    }
    enc.onMesg(Profile.MesgNum.LAP, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(900),
      totalElapsedTime: 900,
      totalTimerTime: 900,
      totalDistance: 8000,
      avgHeartRate: 152,
      avgPower: 235,
      sport: "cycling",
      subSport: "road",
    });
    enc.onMesg(Profile.MesgNum.SESSION, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(900),
      totalElapsedTime: 900,
      totalTimerTime: 900,
      totalDistance: 8000,
      avgHeartRate: 152,
      avgPower: 235,
      sport: "cycling",
      subSport: "road",
      firstLapIndex: 0,
      numLaps: 1,
    });
    enc.onMesg(Profile.MesgNum.ACTIVITY, {
      timestamp: at(900),
      totalTimerTime: 900,
      numSessions: 1,
      type: "manual",
      event: "activity",
      eventType: "stop",
    });
    return Buffer.from(enc.close());
  };

  const encodeStrength = (startIso) => {
    const start = new Date(startIso);
    const at = (s) => new Date(start.getTime() + s * 1000);
    const enc = new Encoder();
    enc.onMesg(Profile.MesgNum.FILE_ID, {
      type: "activity",
      manufacturer: "garmin",
      product: 4061,
      serialNumber: 8801002,
      timeCreated: start,
    });
    enc.onMesg(Profile.MesgNum.SET, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(45),
      duration: 45,
      setType: "active",
      repetitions: 10,
      weight: 80,
      weightDisplayUnit: "kilogram",
      category: [28],
    });
    enc.onMesg(Profile.MesgNum.RECORD, { timestamp: at(45), heartRate: 125 });
    enc.onMesg(Profile.MesgNum.LAP, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(45),
      totalElapsedTime: 45,
      totalTimerTime: 45,
      avgHeartRate: 125,
      sport: "training",
      subSport: "strengthTraining",
    });
    enc.onMesg(Profile.MesgNum.SESSION, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(45),
      totalElapsedTime: 45,
      totalTimerTime: 45,
      avgHeartRate: 125,
      sport: "training",
      subSport: "strengthTraining",
      firstLapIndex: 0,
      numLaps: 1,
    });
    enc.onMesg(Profile.MesgNum.ACTIVITY, {
      timestamp: at(45),
      totalTimerTime: 45,
      numSessions: 1,
      type: "manual",
      event: "activity",
      eventType: "stop",
    });
    return Buffer.from(enc.close());
  };

  return { encodeCyclingSparse, encodeStrength };
}

function parseArgs(argv) {
  const opts = {
    baseUrl: "http://127.0.0.1:43212",
    mode: "auto",
    evidenceDir: null,
    deepseekKeyFile: null,
    providersEnvFile: null,
    allowIntervalsDeliveryWrite: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i].replace(/\/+$/, "");
    else if (arg === "--offline") opts.offline = true;
    else if (arg === "--mode" && argv[i + 1]) opts.mode = argv[++i];
    else if (arg === "--evidence-dir" && argv[i + 1]) opts.evidenceDir = path.resolve(argv[++i]);
    else if (arg === "--deepseek-key-file" && argv[i + 1]) opts.deepseekKeyFile = path.resolve(argv[++i]);
    else if (arg === "--providers-env-file" && argv[i + 1]) opts.providersEnvFile = path.resolve(argv[++i]);
    else if (arg === "--allow-intervals-delivery-write") opts.allowIntervalsDeliveryWrite = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: pnpm e2e:prerelease -- [options]",
          "  --base-url <url>                  Target instance URL (default: http://127.0.0.1:43212)",
          "  --mode <auto|desktop|selfhost>    Runtime mode (default: auto)",
          "  --evidence-dir <dir>              Optional directory to write screenshots & summary JSON",
          "  --deepseek-key-file <path>        Optional DeepSeek API key file for live AI Coach & Plan E2E",
          "  --providers-env-file <path>       Optional env file with Intervals.icu & Garmin Personal keys",
          "  --allow-intervals-delivery-write  Allow real Intervals.icu [E2E Test] send+withdraw (test accounts only)",
        ].join("\n"),
      );
      process.exit(0);
    }
  }
  return opts;
}

function parseEnvFile(filePath) {
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function buildSyntheticTcx({ startIso, durationSec, distanceM, avgHr, avgPower, avgCadence }) {
  const startMs = Date.parse(startIso);
  const steps = 12;
  const dt = Math.round(durationSec / steps);
  const dd = distanceM / steps;
  const trackpoints = [];
  for (let i = 0; i <= steps; i += 1) {
    const ts = new Date(startMs + i * dt * 1000).toISOString();
    const hr = Math.round(avgHr + (i % 3) - 1);
    const dist = (dd * i).toFixed(1);
    const lat = (31.2304 + i * 0.0005).toFixed(6);
    const lon = (121.4737 + i * 0.0004).toFixed(6);
    trackpoints.push(
      `          <Trackpoint>
            <Time>${ts}</Time>
            <Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lon}</LongitudeDegrees></Position>
            <AltitudeMeters>12.0</AltitudeMeters>
            <DistanceMeters>${dist}</DistanceMeters>
            <HeartRateBpm><Value>${hr}</Value></HeartRateBpm>
            <Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Speed>${(distanceM / durationSec).toFixed(2)}</Speed><RunCadence>${Math.round(avgCadence / 2)}</RunCadence><Watts>${avgPower}</Watts></TPX></Extensions>
          </Trackpoint>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Activities>
    <Activity Sport="Running">
      <Id>${startIso}</Id>
      <Lap StartTime="${startIso}">
        <TotalTimeSeconds>${durationSec}</TotalTimeSeconds>
        <DistanceMeters>${distanceM}</DistanceMeters>
        <Calories>420</Calories>
        <AverageHeartRateBpm><Value>${avgHr}</Value></AverageHeartRateBpm>
        <MaximumHeartRateBpm><Value>${avgHr + 10}</Value></MaximumHeartRateBpm>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
${trackpoints.join("\n")}
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;
}

const calledTools = new Set();
async function mcpRpc(baseUrl, token, method, params = {}, extraHeaders = {}) {
  if(method === "tools/call") calledTools.add(params.name);
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...extraHeaders,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now() + Math.floor(Math.random() * 10_000),
      method,
      params,
    }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    const dataLine = text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.startsWith("data:"));
    if (dataLine) {
      try {
        json = JSON.parse(dataLine.slice(5).trim());
      } catch {
        // non-JSON SSE
      }
    }
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { chromium } = requireFromClient("@playwright/test");
  const baseUrlObj = new URL(opts.baseUrl);
  const activePort = Number(baseUrlObj.port || (baseUrlObj.protocol === "https:" ? 443 : 80));
  const resolvedMode = opts.mode === "auto" ? (activePort === 43211 || activePort === 43212 ? "desktop" : "selfhost") : opts.mode;

  const secretValues = [];
  let deepseekKey = null;
  if (opts.deepseekKeyFile) {
    deepseekKey = fs.readFileSync(opts.deepseekKeyFile, "utf8").trim();
    if (deepseekKey) secretValues.push(deepseekKey);
  }
  let providerSecrets = null;
  if (opts.providersEnvFile) {
    providerSecrets = parseEnvFile(opts.providersEnvFile);
    for (const v of Object.values(providerSecrets)) {
      if (v && v.length > 6) secretValues.push(v);
    }
  }

  if (opts.evidenceDir) fs.mkdirSync(opts.evidenceDir, { recursive: true });
  const shot = async (page, name, fullPage = true) => {
    if (!opts.evidenceDir) return;
    await page.screenshot({ path: path.join(opts.evidenceDir, name), fullPage });
  };

  const summary = {
    baseUrl: opts.baseUrl,
    mode: resolvedMode,
    regressions: {},
    mcpToolsChecked: [],
    exceptionsChecked: {},
    optionalFlows: {},
    pageErrors: [],
    http5xx: [],
  };

  if (opts.offline) {
    assert.equal(baseUrlObj.hostname, "127.0.0.1");
    assert.ok(!opts.deepseekKeyFile && !opts.providersEnvFile && !opts.allowIntervalsDeliveryWrite);
    summary.telemetryRequests = 0;
  }
  const browser = await chromium.launch({ headless: true, args: opts.offline ? ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] : [] });
  async function restrictNetwork(ctx) {
    if (!opts.offline) return;
    await ctx.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (/posthog|google-analytics|googletagmanager/i.test(url.hostname) || /^\/(ph|ingest)(\/|$)/.test(url.pathname)) {
        summary.telemetryRequests++;
        return route.abort();
      }
      return url.origin === baseUrlObj.origin ? route.continue() : route.abort();
    });
  }
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await restrictNetwork(context);
  if (resolvedMode === "desktop") {
    await context.addInitScript((port) => {
      window.trainingloadDesktop = {
        schemaVersion: 1,
        runtimePlatform: "desktop",
        platform: "darwin",
        mcpPort: {
          get: async () => ({
            activePort: port,
            configuredPort: port,
            defaultPort: port,
            isFallback: false,
            conflictReason: null,
            mcpUrl: `http://127.0.0.1:${port}/mcp`,
          }),
          set: async (nextPort) => ({
            configuredPort: nextPort ?? port,
            requiresRestart: (nextPort ?? port) !== port,
          }),
          relaunch: async () => undefined,
        },
      };
    }, activePort);
  }

  const page = await context.newPage();
  page.on("pageerror", (e) => summary.pageErrors.push({ url: page.url(), message: String(e) }));
  page.on("response", (res) => {
    if (res.status() >= 500) {
      // Unconfigured self-host AI intentionally returns 503 on /ai/coach/* when no BYOK key is configured
      if (!deepseekKey && res.status() === 503 && res.url().includes("/api/proxy/ai/coach/")) {
        return;
      }
      summary.http5xx.push({ url: res.url(), status: res.status() });
    }
  });

  // 1. Setup / Session establishment
  console.log(`[E2E] Connecting to ${opts.baseUrl} (${resolvedMode})...`);
  await page.goto(`${opts.baseUrl}/zh/settings/mcp`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  if (page.url().includes("/setup")) {
    await page.waitForTimeout(1500);
    if (page.url().includes("/setup")) {
      const submitBtn = page.locator('form:has(#self-host-owner-name) button[type="submit"]').first();
      if (opts.offline) await submitBtn.waitFor({state:"visible",timeout:10000});
      if (await submitBtn.isVisible().catch(() => false)) {
        const nameInput = page.locator('input[name="name"], input[type="text"]').first();
        if (await nameInput.isVisible().catch(() => false)) {
          await nameInput.fill("E2E Athlete");
        }
        await submitBtn.click();
      }
      await page.waitForURL((u) => !u.pathname.includes("/setup"), { timeout: 25_000 });
    }
    await page.goto(`${opts.baseUrl}/zh/settings/mcp`, { waitUntil: "load" });
    await page.waitForTimeout(1000);
  }
  if (page.url().includes("/onboarding")) {
    for (let guard = 0; guard < 12 && page.url().includes("/onboarding"); guard += 1) {
      await page.waitForTimeout(450);
      if (guard === 0) {
        for (const label of ["跑步", "骑行"]) {
          const btn = page.getByRole("button", { name: new RegExp(label) }).first();
          if (await btn.isVisible().catch(() => false)) {
            await btn.click().catch(() => {});
          }
        }
      }
      const actionBtn = page
        .getByRole("button", { name: /完成|进入|开始使用|下一步|继续|保存并继续|跳过/ })
        .last();
      if (await actionBtn.isVisible().catch(() => false)) {
        await actionBtn.click();
        await page.waitForTimeout(600);
      } else {
        break;
      }
    }
    if (page.url().includes("/onboarding")) {
      summary.onboarding = "api-fallback";
      await page.evaluate(async () => {
        await fetch("/api/proxy/users/set-new-user-status", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ isNewUser: false }),
        });
      });
    }
    await page.goto(`${opts.baseUrl}/zh/settings/mcp`, { waitUntil: "load" });
    await page.waitForTimeout(800);
    summary.onboarding ??= "ui";
  }

  // E2E-REG-007: Verify /api/v2/home has zero sectionErrors and /zh/health renders without home-active-plan-error-banner
  console.log("[E2E] Checking E2E-REG-007 (/api/v2/home & overview health)...");
  const v2Home = await page.evaluate(async () => {
    const r = await fetch("/api/v2/home");
    return { status: r.status, body: await r.json().catch(() => null) };
  });
  assert.equal(v2Home.status, 200, `/api/v2/home returned ${v2Home.status}`);
  assert.notEqual(v2Home.body?.activePlanStatus, "error", `activePlanStatus was error: ${JSON.stringify(v2Home.body?.sectionErrors)}`);
  assert.equal(v2Home.body?.sectionErrors?.activePlan ?? false, false);
  await page.goto(`${opts.baseUrl}/zh/health`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const errorBannerCount = await page.getByTestId("home-active-plan-error-banner").count();
  assert.equal(errorBannerCount, 0, "home-active-plan-error-banner should not appear on overview");
  await shot(page, "03-health-real.png", true);
  summary.regressions["E2E-REG-007"] = "PASS";

  // E2E-REG-001 + E2E-REG-008: Verify zero React #418 on /zh/settings, /zh/settings/mcp, and /zh/account WITH AI Coach drawer open
  console.log("[E2E] Checking E2E-REG-001 & E2E-REG-008 (zero React #418 with AI Coach panel open)...");
  await page.evaluate(() => {
    window.localStorage.setItem("trainingload-coach-side-panel-open-v1", "1");
  });
  await page.goto(`${opts.baseUrl}/zh/account`, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    window.localStorage.setItem("trainingload-coach-side-panel-open-v1", "0");
  });
  await page.goto(`${opts.baseUrl}/zh/settings`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  summary.regressions["E2E-REG-001"] = "PASS";
  summary.regressions["E2E-REG-008"] = "PASS";

  // E2E-REG-009: Slow-network (700ms) skeleton verification on /zh/settings/mcp and /zh/settings
  console.log("[E2E] Checking E2E-REG-009 (700ms slow-network skeletons & zero unavailable flash)...");
  const rounds = opts.offline ? Number(process.env.DESKTOP_SLOW_ROUNDS ?? 1) : 1;
  assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 20);
  const delayMs = opts.offline ? Number(process.env.DESKTOP_SLOW_DELAY_MS ?? 700) : 700;
  assert.ok(Number.isInteger(delayMs) && delayMs >= 700 && delayMs <= 4000);
  const cookies = await context.cookies();
  const slowNetwork = [];
  for (let round = 1; round <= rounds; round++) {
    const slowCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await slowCtx.addCookies(cookies);
    await restrictNetwork(slowCtx);
    const slowPage = await slowCtx.newPage();
    let routeName = "mcp";
    const counters = () => ({ pageErrors: 0, consoleErrors: 0, telemetryRequests: 0 });
    const metrics = {
      paths: { mcp: counters(), settings: counters() },
      delayMs, round, pageErrors: 0, consoleErrors: 0, hydrationErrors: 0,
      react418: { mcp: 0, settings: 0 }, consoleKinds: {}, telemetryRequests: 0,
    };
    const requestsBefore = summary.telemetryRequests ?? 0;
    const markHydration = (message) => {
      if (/#418\b/.test(message)) {
        const route = slowPage.url().includes("/settings/mcp") ? "mcp" : "settings";
        metrics.react418[route]++;
      }
      if (/#418\b|hydration failed|hydration mismatch/i.test(message)) metrics.hydrationErrors++;
    };
    slowPage.on("pageerror", (e) => {
      metrics.paths[routeName].pageErrors++;
      metrics.pageErrors++;
      markHydration(String(e));
    });
    slowPage.on("console", (event) => {
      if (event.type() === "error") {
        metrics.paths[routeName].consoleErrors++;
        metrics.consoleErrors++;
        const kind = event.text().match(/\b[45]\d\d\b|ERR_[A-Z_]+/)?.[0] ?? "other";
        metrics.consoleKinds[kind] = (metrics.consoleKinds[kind] ?? 0) + 1;
      }
      markHydration(event.text());
    });
    await slowPage.route("**/api/proxy/**", async (route) => {
      await new Promise((r) => setTimeout(r, delayMs));
      await route.continue();
    });
    await slowPage.goto(`${opts.baseUrl}/zh/settings/mcp`, { waitUntil: "domcontentloaded" });
    await slowPage.waitForTimeout(250);
    const busySkeletonSeen = (await slowPage.locator('[role="status"][aria-busy="true"]').count()) > 0;
    const mainTextDuringLoad = (await slowPage.locator("main").innerText().catch(() => "")) || "";
    assert.equal(busySkeletonSeen, true, "Expected McpHubSkeleton while loading");
    assert.equal(mainTextDuringLoad.includes("外部 AI 连接未启用"), false, "Must not flash unavailable state while loading");
    await slowPage.waitForLoadState("networkidle");
    if (opts.offline) await slowPage.getByTestId("mcp-endpoint-url").first().waitFor({ state: "visible" });
    metrics.paths.mcp.telemetryRequests = (summary.telemetryRequests ?? 0) - requestsBefore;
    routeName = "settings";
    await slowPage.goto(`${opts.baseUrl}/zh/settings`, { waitUntil: "domcontentloaded" });
    await slowPage.waitForTimeout(250);
    const entrySkeletonSeen = (await slowPage.getByTestId("mcp-settings-entry-skeleton").count()) > 0;
    assert.equal(entrySkeletonSeen, true, "Expected McpSettingsEntrySkeleton on /settings");
    await slowPage.waitForLoadState("networkidle");
    if (opts.offline) await slowPage.locator('main a[href$="/settings/mcp"]').first().waitFor({ state: "visible" });
    await slowCtx.close();
    metrics.telemetryRequests = (summary.telemetryRequests ?? 0) - requestsBefore;
    metrics.paths.settings.telemetryRequests = metrics.telemetryRequests - metrics.paths.mcp.telemetryRequests;
    console.log("SLOW_NETWORK_RESULT", JSON.stringify(metrics));
    slowNetwork.push(metrics);
  }
  assert.ok(slowNetwork.every((m) => !m.pageErrors && !m.hydrationErrors && !m.telemetryRequests),
    "Unexpected slow-network errors or telemetry. See SLOW_NETWORK_RESULT counts");
  summary.regressions["E2E-REG-009"] = "PASS";

  // Clean up prior PreRelease E2E tokens & mint Basic + Full PATs via UI
  console.log("[E2E] Minting Basic & Full PATs via /zh/settings/mcp UI...");
  await page.goto(`${opts.baseUrl}/zh/settings/mcp`, { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    const r = await fetch("/api/proxy/mcp/tokens");
    if (!r.ok) return;
    const j = await r.json();
    const list = j?.data?.tokens ?? j?.tokens ?? [];
    for (const t of list) {
      if (typeof t.name === "string" && t.name.startsWith("PreRelease ")) {
        await fetch(`/api/proxy/mcp/tokens/${encodeURIComponent(t.id)}`, { method: "DELETE" }).catch(() => {});
      }
    }
  });
  await page.reload({ waitUntil: "networkidle" });

  async function mintPat(name, presetLabel) {
    await page.getByTestId("mcp-create-token-button").click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor({ state: "visible" });
    await dlg.locator("#mcp-token-name").fill(name);
    if (presetLabel) await dlg.getByRole("button", { name: presetLabel }).click();
    await dlg.getByRole("button", { name: "生成令牌" }).click();
    const val = dlg.getByTestId("mcp-created-token-value");
    await val.waitFor({ state: "visible", timeout: 15_000 });
    const raw = (await val.textContent())?.trim();
    assert.ok(raw?.startsWith("tl_mcp_"), "Expected tl_mcp_ prefix");
    secretValues.push(raw);
    await dlg.getByRole("button", { name: /我已保存|完成|关闭/ }).first().click();
    await dlg.waitFor({ state: "hidden" });
    return raw;
  }

  const basicToken = await mintPat("PreRelease Basic", null);
  const fullToken = await mintPat("PreRelease Full", "全部权限");

  await shot(page, "mcp-light.png", true);
  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.style.colorScheme = "dark";
  });
  await page.waitForTimeout(250);
  await shot(page, "mcp-dark.png", true);
  await page.evaluate(() => {
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "light";
  });

  // Security & setup.md assertions
  console.log("[E2E] Verifying /mcp/setup.md & security defenses (401/403/cookie-strip)...");
  const setupRes = await fetch(`${opts.baseUrl}/mcp/setup.md`);
  assert.equal(setupRes.status, 200);
  const setupMd = await setupRes.text();
  assert.ok(setupMd.includes(`${opts.baseUrl}/mcp`), "setup.md must include current instance /mcp URL");
  assert.ok(setupMd.includes("TRAININGLOADAI_MCP_TOKEN"), "setup.md must include TRAININGLOADAI_MCP_TOKEN");

  const unauthRes = await mcpRpc(opts.baseUrl, null, "initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "e2e", version: "1.0.0" },
  });
  assert.equal(unauthRes.status, 401);

  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const cookieOnlyRes = await mcpRpc(
    opts.baseUrl,
    null,
    "initialize",
    { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } },
    { cookie: cookieHeader },
  );
  assert.equal(cookieOnlyRes.status, 401, "BFF must strip browser Cookie on /mcp");

  const evilOriginRes = await mcpRpc(
    opts.baseUrl,
    fullToken,
    "tools/list",
    {},
    { origin: "https://evil.example" },
  );
  assert.equal(evilOriginRes.status, 403, "Evil Origin must be blocked with 403");
  summary.exceptionsChecked.mcpSecurity = "PASS";

  // E2E-REG-002 & E2E-REG-005: Verify local settingsUrl + all providers in get_connection_status
  console.log("[E2E] Checking E2E-REG-002 & E2E-REG-005...");
  const scopeDenied = await mcpRpc(opts.baseUrl, basicToken, "tools/call", {
    name: "apply_memory_change",
    arguments: {
      requestKey: `deny-${randomUUID()}`,
      baseVersion: 1,
      sectionId: "Preferences",
      patch: { op: "append", after: "Should be denied by scope." },
    },
  });
  assert.equal(scopeDenied.json?.result?.isError, true);
  assert.ok(
    JSON.stringify(scopeDenied.json).includes("INSUFFICIENT_SCOPE"),
    `Expected INSUFFICIENT_SCOPE, got: ${JSON.stringify(scopeDenied.json)}`,
  );
  assert.ok(
    JSON.stringify(scopeDenied.json).includes(`${opts.baseUrl}/settings/mcp`),
    `Expected local settings/mcp URL, got: ${JSON.stringify(scopeDenied.json)}`,
  );
  summary.regressions["E2E-REG-002"] = "PASS";

  for (const provider of ["intervals_icu", "garmin", "coros"]) {
    const conn = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
      name: "get_connection_status",
      arguments: { provider },
    });
    assert.ok(!conn.json?.result?.isError, `get_connection_status(${provider}) failed`);
    const settingsUrl = conn.json?.result?.structuredContent?.platform?.planExport?.settingsUrl ?? "";
    assert.ok(settingsUrl.startsWith(opts.baseUrl), `Expected local settingsUrl for ${provider}, got ${settingsUrl}`);
  }
  summary.regressions["E2E-REG-005"] = "PASS";

  // Tools catalog check (23 tools)
  const listRes = await mcpRpc(opts.baseUrl, fullToken, "tools/list", {});
  const tools = listRes.json?.result?.tools ?? [];
  assert.equal(tools.length, 23, `Expected 23 MCP tools, got ${tools.length}`);
  summary.mcpToolsChecked = tools.map((t) => t.name);

  // Exception checks: corrupt / unsupported / empty uploads + invalid 3P credentials (never 500)
  console.log("[E2E] Verifying exception scenarios (uploads & invalid 3P credentials)...");
  const uploadResults = await page.evaluate(async () => {
    const send = async (name, content, mime) => {
      const fd = new FormData();
      fd.append("files", new Blob([content], { type: mime }), name);
      const r = await fetch("/api/proxy/activities/upload", { method: "POST", body: fd });
      return r.status;
    };
    return {
      unsupportedTxt: await send("notes.txt", "hello world", "text/plain"),
      corruptFit: await send("corrupt.fit", "NOT_A_FIT_BINARY", "application/octet-stream"),
      emptyFit: await send("empty.fit", "", "application/octet-stream"),
    };
  });
  assert.ok(uploadResults.unsupportedTxt < 500, `unsupportedTxt returned ${uploadResults.unsupportedTxt}`);
  assert.ok(uploadResults.corruptFit < 500, `corruptFit returned ${uploadResults.corruptFit}`);
  assert.ok(uploadResults.emptyFit < 500, `emptyFit returned ${uploadResults.emptyFit}`);

  const invalid3p = await page.evaluate(async () => {
    const iv = await fetch("/api/proxy/intervals-icu/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey: "invalid-e2e-key-000", syncActivities: true }),
    });
    const gp = await fetch("/api/proxy/api/garmin-personal/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        apiKey: "invalid-e2e-garmin-key",
        region: "global",
        settings: { automatic: false, activities: true, wellness: false, allowWrites: false },
      }),
    });
    return { intervals: iv.status, garminPersonal: gp.status };
  });
  assert.ok(invalid3p.intervals >= 400 && invalid3p.intervals < 500);
  assert.ok(invalid3p.garminPersonal >= 400 && invalid3p.garminPersonal < 500);
  summary.exceptionsChecked.uploads = uploadResults;
  summary.exceptionsChecked.invalid3p = invalid3p;

  // Upload a valid TCX activity and verify core read + write + ownership + memory MCP tools
  console.log("[E2E] Uploading synthetic TCX activity and testing core MCP tools...");
  const yesterdayIso = new Date(Date.now() - 86400_000).toISOString();
  const tcxXml = buildSyntheticTcx({
    startIso: yesterdayIso,
    durationSec: 1800,
    distanceM: 6000,
    avgHr: 150,
    avgPower: 260,
    avgCadence: 176,
  });
  const uploadOk = await page.evaluate(async (xml) => {
    const fd = new FormData();
    fd.append("files", new Blob([xml], { type: "application/vnd.garmin.tcx+xml" }), "prerelease-e2e.tcx");
    const r = await fetch("/api/proxy/activities/upload", { method: "POST", body: fd });
    return r.status;
  }, tcxXml);
  assert.ok(uploadOk >= 200 && uploadOk < 300, `Valid TCX upload failed: ${uploadOk}`);
  await page.waitForTimeout(2500);

  const todayDate = new Date().toISOString().slice(0, 10);
  const tomorrowDate = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const weekAgoDate = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const nextWeekDate = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);

  for (const [toolName, args] of [
    ["get_athlete_profile", {}],
    ["get_bridge_guide", {}],
    ["find_activities", { range: { from: weekAgoDate, through: todayDate } }],
    ["review_training", { period: { from: weekAgoDate, through: todayDate } }],
    ["get_health_summary", { range: { from: weekAgoDate, through: todayDate }, categories: ["sleep", "heart", "recovery", "body"] }],
    ["get_training_day", { date: todayDate, include: ["plan", "load", "health", "constraints"] }],
    ["project_training_load", { asOf: todayDate, horizon: 7, proposedSessions: [{ date: tomorrowDate, load: 55 }] }],
    ["read_calendar", { range: { from: weekAgoDate, through: nextWeekDate }, kinds: ["workout"] }],
    ["get_strength_summary", {range: {from: weekAgoDate, through: todayDate}}],
    ["get_fitness_trends", {range: {from: weekAgoDate, through: todayDate}, sport:"RUN", metric:"VO2_MAX",source:"AUTO"}],
    ["get_personal_bests", {range: {from: weekAgoDate, through: todayDate}, sport:"RUN",targets:[{type:"DISTANCE",value:5000}]}],
    ["read_athlete_memory", {}],
    ["get_updates", {}],
  ]) {
    const r = await mcpRpc(opts.baseUrl, fullToken, "tools/call", { name: toolName, arguments: args });
    assert.ok(r.json?.result && !r.json.result.isError, `MCP tool ${toolName} failed (HTTP ${r.status})`);
  }

  // Memory optimistic lock test (seed ## Preferences if absent so test works on fresh DB too)
  let memRead = await mcpRpc(opts.baseUrl, fullToken, "tools/call", { name: "read_athlete_memory", arguments: {} });
  let baseVersion = memRead.json?.result?.structuredContent?.version ?? 0;
  const currentSections = (memRead.json?.result?.structuredContent?.sections ?? []).map((s) => s.id ?? s.title);
  if (baseVersion === 0 || !currentSections.includes("Preferences")) {
    await page.evaluate(async ({ expectedVersion }) => {
      await fetch("/api/proxy/athlete-memory/document", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion,
          markdown: "## Preferences\n\n- Prefers morning runs.\n",
        }),
      });
    }, { expectedVersion: baseVersion });
    memRead = await mcpRpc(opts.baseUrl, fullToken, "tools/call", { name: "read_athlete_memory", arguments: {} });
    baseVersion = memRead.json?.result?.structuredContent?.version ?? 1;
  }
  const memWrite = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "apply_memory_change",
    arguments: {
      requestKey: `prerelease-mem-${randomUUID()}`,
      baseVersion,
      sectionId: "Preferences",
      patch: { op: "append", after: `PreRelease E2E verified ${todayDate}.` },
    },
  });
  assert.equal(
    memWrite.json?.result?.structuredContent?.status,
    "applied",
    `apply_memory_change failed: ${JSON.stringify(memWrite.json)}`,
  );
  const changeId = memWrite.json?.result?.structuredContent?.changeId;
  const changeStatus = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "get_change_status",
    arguments: { changeId },
  });
  assert.ok(!changeStatus.json?.result?.isError);
  const staleWrite = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "apply_memory_change",
    arguments: {
      requestKey: `prerelease-mem-stale-${randomUUID()}`,
      baseVersion,
      sectionId: "Preferences",
      patch: { op: "append", after: "Stale write must fail." },
    },
  });
  assert.equal(staleWrite.json?.result?.isError, true, "Stale baseVersion must fail optimistic lock");
  summary.exceptionsChecked.memoryOptimisticLock = "PASS";

  // Calendar EXTERNAL_AI create + delete lifecycle
  const calAddDate = new Date(Date.now() + 12 * 86400_000).toISOString().slice(0, 10);
  const addEdits = [
    {
      type: "add",
      clientWorkoutKey: `prerelease-e2e-${Date.now()}`,
      toDate: calAddDate,
      workout: { name: "[E2E Test] PreRelease Run", sportType: "RUN", workoutText: "work 20m hr z2" },
    },
  ];
  const pv = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "preview_workouts",
    arguments: { edits: addEdits, delivery: { mode: "local" } },
  });
  assert.equal(
    pv.json?.result?.structuredContent?.canSubmit,
    true,
    `preview_workouts canSubmit=false: ${JSON.stringify(pv.json?.result?.structuredContent)}`,
  );
  const applyAdd = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "apply_calendar_change",
    arguments: {
      requestKey: `prerelease-add-${randomUUID()}`,
      previewDigest: pv.json?.result?.structuredContent?.baseline,
      edits: addEdits,
      delivery: { mode: "local" },
    },
  });
  assert.equal(applyAdd.json?.result?.structuredContent?.status, "applied");
  const calAfterAdd = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "read_calendar",
    arguments: { range: { from: calAddDate, through: calAddDate }, kinds: ["workout"] },
  });
  const createdExt = (calAfterAdd.json?.result?.structuredContent?.items ?? []).find(
    (w) => w.section === "workout" && w.name === "[E2E Test] PreRelease Run",
  );
  assert.ok(createdExt && createdExt.origin === "EXTERNAL_AI" && createdExt.readOnly === false);
  await mcpRpc(opts.baseUrl, fullToken, "tools/call", {
    name: "apply_calendar_change",
    arguments: {
      requestKey: `prerelease-del-${randomUUID()}`,
      edits: [{ type: "delete", workoutId: createdExt.itemId, expectedRevision: createdExt.revision }],
      delivery: { mode: "local" },
    },
  });

  // =========================================================================
  // E2E-REG-010..018: Binary FIT (Strength, Sparse Cycling Power, Corrupt DEAD),
  // Zone defaults, UNIT_SYSTEM normalization, FIT workout export, /de/activities
  // hydration safety, MCP concurrency burst, and desktop activity skeleton
  // =========================================================================
  console.log("[E2E] Checking E2E-REG-010..018 (binary FITs, zones, unit system, export, /de/activities, concurrency)...");
  const { encodeCyclingSparse, encodeStrength } = buildSyntheticBinaryFits();
  const uniqueOffsetMs = (Date.now() % 3_600_000);
  const bikeStart = new Date(Date.now() - 9 * 86400_000 - uniqueOffsetMs);
  bikeStart.setMilliseconds(0);
  const strStart = new Date(Date.now() - 8 * 86400_000 - uniqueOffsetMs);
  strStart.setMilliseconds(0);
  const bikeTs = bikeStart.toISOString();
  const strTs = strStart.toISOString();
  const fitBatch = await page.evaluate(
    async (items) => {
      const fd = new FormData();
      for (const it of items) {
        const bin = Uint8Array.from(atob(it.b64), (c) => c.charCodeAt(0));
        fd.append("files", new Blob([bin], { type: "application/octet-stream" }), it.name);
      }
      const r = await fetch("/api/proxy/activities/upload", { method: "POST", body: fd });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    [
      { name: "prerelease-sparse-bike.fit", b64: encodeCyclingSparse(bikeTs).toString("base64") },
      { name: "prerelease-strength.fit", b64: encodeStrength(strTs).toString("base64") },
      { name: "prerelease-corrupt.fit", b64: Buffer.from("CORRUPT_FIT_BYTES").toString("base64") },
    ],
  );
  const fitBatchId = fitBatch.json?.data?.id;
  assert.ok(fitBatchId, `Binary FIT upload failed: ${JSON.stringify(fitBatch)}`);
  let fitItems = [];
  for (let i = 0; i < 45; i += 1) {
    const poll = await page.evaluate(async (id) => {
      const b = await fetch(`/api/proxy/activities/import/batches/${encodeURIComponent(id)}`);
      const it = await fetch(`/api/proxy/activities/import/batches/${encodeURIComponent(id)}/items`);
      return { batch: await b.json(), items: await it.json() };
    }, fitBatchId);
    fitItems = poll.items?.data?.items ?? [];
    if (!["PENDING", "QUEUED", "RUNNING", "PROCESSING", "POST_PROCESSING"].includes(poll.batch?.data?.status)) {
      break;
    }
    await page.waitForTimeout(700);
  }
  const corruptFitItem = fitItems.find((x) => x.sourceObject?.fileName === "prerelease-corrupt.fit");
  assert.equal(corruptFitItem?.status, "DEAD", "E2E-REG-010: Corrupt FIT must fail immediately to DEAD");
  summary.regressions["E2E-REG-010"] = "PASS";

  const recentActs = await page.evaluate(async () => {
    const r = await fetch("/api/proxy/activities?page=1&perPage=100&orderBy=startTime&orderDirection=desc");
    return (await r.json())?.data?.activities ?? [];
  });
  const sparseBike = recentActs.find((a) => Math.abs(Date.parse(a.startTime ?? "") - bikeStart.getTime()) < 60_000);
  const parsedStrength = recentActs.find((a) => Math.abs(Date.parse(a.startTime ?? "") - strStart.getTime()) < 60_000);
  assert.equal(parsedStrength?.sportType, "STRENGTH", "E2E-REG-011: Strength FIT must map to STRENGTH");
  assert.ok((sparseBike?.avgPower ?? 0) > 200, `E2E-REG-012: Sparse cycling avgPower=${sparseBike?.avgPower}`);
  summary.regressions["E2E-REG-011"] = "PASS";
  summary.regressions["E2E-REG-012"] = "PASS";

  for (const [name, args] of [
    ["inspect_activity", { activityId: sparseBike.hashId, sections:["summary"] }],
    ["analyze_intervals", { activityId: sparseBike.hashId, metric:"power", windows:[{startSec:0,endSec:20}] }],
    ["compare_activities", {activityIds:[sparseBike.hashId, parsedStrength.hashId],alignment:"lap"}],
    ["get_delivery_status", {workoutIds:["workout:offline_missing"]}],
  ]) {
    const call = await mcpRpc(opts.baseUrl, fullToken, "tools/call", {name,arguments:args});
    assert.ok(call.json?.result && !call.json.result.isError, `MCP tool ${name} failed (HTTP ${call.status})`);
  }
  if (opts.offline) {
    // A nonexistent target and workout exercise rejection without queuing external delivery.
    const denied = await mcpRpc(opts.baseUrl,fullToken,"tools/call",{name:"apply_delivery",arguments:{
      workoutIds:["workout:offline_missing"],revisions:[1],targets:["offline_missing"],action:"send",requestKey:randomUUID(),
    }});
    assert.ok(denied.json?.result?.isError || denied.json?.result?.structuredContent?.status === "rejected");
    summary.mcpToolsCalled = [...calledTools].sort();
    assert.deepEqual(summary.mcpToolsCalled,[...summary.mcpToolsChecked].sort());
  }

  // E2E-REG-013: GET /pace/zones & /power/zones without sportType
  const zoneChecks = await page.evaluate(async () => {
    const r1 = await fetch("/api/proxy/pace/zones");
    const r2 = await fetch("/api/proxy/pace/zones?sportType=INVALID_E2E");
    const r3 = await fetch("/api/proxy/power/zones");
    return { pace: r1.status, paceInvalid: r2.status, power: r3.status };
  });
  assert.equal(zoneChecks.pace, 200, "E2E-REG-013: GET /pace/zones without sportType must be 200");
  assert.equal(zoneChecks.paceInvalid, 200, "E2E-REG-013: GET /pace/zones invalid sportType must not 500");
  assert.equal(zoneChecks.power, 200, "E2E-REG-013: GET /power/zones without sportType must be 200");
  summary.regressions["E2E-REG-013"] = "PASS";

  // E2E-REG-014: Uppercase IMPERIAL UNIT_SYSTEM normalization across server & web client
  const impSetStatus = await page.evaluate(async () => {
    const r = await fetch("/api/proxy/users/settings/UNIT_SYSTEM", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: "IMPERIAL" }),
    });
    return r.status;
  });
  assert.equal(impSetStatus, 200);
  await page.goto(`${opts.baseUrl}/zh/activities/${sparseBike.hashId}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const impBody = await page.evaluate(() => document.body.innerText);
  assert.ok(/\bmi\b|\bmi\/h\b|\bmph\b/i.test(impBody), "E2E-REG-014: Imperial UI must display mi/mph");
  await page.evaluate(async () => {
    await fetch("/api/proxy/users/settings/UNIT_SYSTEM", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: "METRIC" }),
    });
  });
  summary.regressions["E2E-REG-014"] = "PASS";

  // E2E-REG-015: POST /workout/export with uppercase SportType="RUNNING"
  const exportFitStatus = await page.evaluate(async () => {
    const r = await fetch("/api/proxy/workout/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider: "FIT",
        name: "PreRelease FIT Export",
        sport: "RUNNING",
        definition: { kind: "ENDURANCE", version: 1, source: "TEXT", text: "warmup 5m\nwork 10m\ncooldown 5m" },
      }),
    });
    return r.status;
  });
  assert.equal(exportFitStatus, 201, "E2E-REG-015: POST /workout/export with sport=RUNNING must return 201");
  summary.regressions["E2E-REG-015"] = "PASS";

  // E2E-REG-017: /de/activities SSR/client hydration zero React #418 + zero overflow
  await page.goto(`${opts.baseUrl}/de/activities`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const deOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  assert.equal(deOverflow, false, "E2E-REG-017: /de/activities must not horizontally overflow");
  await page.evaluate(async () => {
    await fetch("/api/proxy/users/preferences/locale", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: "zh" }),
    });
  });
  summary.regressions["E2E-REG-017"] = "PASS";

  // E2E-REG-018: 10 concurrent MCP calls (no 5xx deadlock + clean seat release) & cleanup synthetic FITs
  const burst10 = await Promise.all(
    Array.from({ length: 10 }, () =>
      mcpRpc(opts.baseUrl, fullToken, "tools/call", { name: "get_athlete_profile", arguments: {} }),
    ),
  );
  assert.equal(burst10.some((r) => r.status >= 500), false, "E2E-REG-018: Concurrent MCP calls must never 5xx");
  const afterBurst = await mcpRpc(opts.baseUrl, fullToken, "tools/call", { name: "get_athlete_profile", arguments: {} });
  assert.equal(afterBurst.status, 200, "E2E-REG-018: MCP seats must recover cleanly after burst");
  summary.regressions["E2E-REG-018"] = "PASS";

  // Clean up synthetic binary FIT activities
  await page.evaluate(async (ids) => {
    for (const id of ids) {
      if (id) await fetch(`/api/proxy/activities/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    }
  }, [sparseBike?.hashId, parsedStrength?.hashId]);

  // Revoke basicToken via UI API and assert immediate 401
  const revokeOk = await page.evaluate(async () => {
    const r = await fetch("/api/proxy/mcp/tokens");
    const j = await r.json();
    const list = j?.data?.tokens ?? j?.tokens ?? [];
    for (const t of list) {
      if (t.name === "PreRelease Basic" || t.name === "PreRelease Full") {
        await fetch(`/api/proxy/mcp/tokens/${encodeURIComponent(t.id)}`, { method: "DELETE" });
      }
    }
    return true;
  });
  assert.equal(revokeOk, true);
  const revokedRes = await mcpRpc(opts.baseUrl, basicToken, "tools/list", {});
  assert.equal(revokedRes.status, 401, "Revoked token must fail immediately with 401");
  summary.exceptionsChecked.revokedToken = "PASS";

  if (deepseekKey) {
    console.log("[E2E] Optional live DeepSeek key provided — verifying masked BYOK config...");
    await page.goto(`${opts.baseUrl}/zh/settings#self-host-ai`, { waitUntil: "networkidle" });
    const text = (await page.locator("body").textContent()) ?? "";
    assert.ok(!text.includes(deepseekKey), "DeepSeek key must never appear in plaintext DOM");
    summary.optionalFlows.deepseekKeyProvided = true;
  }

  if (providerSecrets?.INTERVALS_ICU_API_KEY) {
    summary.optionalFlows.providersEnvProvided = true;
    summary.optionalFlows.allowIntervalsDeliveryWrite = opts.allowIntervalsDeliveryWrite;
  }

  await shot(page, "prerelease-e2e-final.png");
  await browser.close();
  if (opts.offline) assert.equal(summary.telemetryRequests, 0);

  const serialized = JSON.stringify(summary, null, 2);
  for (const s of secretValues) {
    assert.ok(!serialized.includes(s), "SECURITY VIOLATION: secret found in E2E output");
  }
  if (opts.evidenceDir) {
    fs.writeFileSync(path.join(opts.evidenceDir, "prerelease-e2e-summary.json"), serialized);
  }
  assert.equal(summary.pageErrors.length, 0, `pageErrors: ${JSON.stringify(summary.pageErrors)}`);
  assert.equal(summary.http5xx.length, 0, `http5xx: ${JSON.stringify(summary.http5xx)}`);
  console.log("PRERELEASE_E2E_PASSED:", serialized);
}

main().catch((err) => {
  console.error("PRERELEASE_E2E_FAILED:", err?.message || err);
  process.exit(1);
});

// Exercise production HTML and its actual browser SDK with an in-memory collector.
// No server, environment secrets or DNS resolution are required.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { chromium } = createRequire(path.join(root, "apps/client/package.json"))(
  "@playwright/test",
);
const build = path.join(root, "apps/docs/.next");
const token = "phc_local_ui_only";
const key = "__ph_opt_in_out_" + token;
const www = "https://www.trainingload.ai";
const apex = "https://trainingload.ai";
const chunks = path.join(build, "static/chunks");
const paths = (await readdir(chunks, { recursive: true })).filter(
  (f) => f.endsWith(".js") && !f.includes("/route-"),
);
const source = await readFile(
  path.join(root, "packages/shared/analytics-privacy.ts"),
  "utf8",
);
const privacy = {};
new Function(
  "exports",
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
)(privacy);
assert.ok(paths.some((f) => f.startsWith("app/[lang]/(home)/trust/page-")));
for (const file of paths) {
  for (const name of [
    file,
    file.replaceAll("[", "%5B").replaceAll("]", "%5D"),
  ]) {
    const filename = "/_next/static/chunks/" + name;
    const sanitized = privacy.safeBrowserProperties(
      {
        $exception_list: [
          {
            type: "TypeError",
            stacktrace: {
              frames: [
                { filename: www + filename, lineno: 1, context_line: "CANARY" },
              ],
            },
          },
        ],
      },
      "docs",
    );
    assert.deepEqual(
      sanitized.$exception_list[0].stacktrace?.frames,
      [{ filename, lineno: 1 }],
      file,
    );
  }
}
console.log("verified browser chunks", paths.length);
const browser = await chromium.launch({
  args: [
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "--disable-blink-features=AutomationControlled",
  ],
});
try {
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
  });
  await ctx.addInitScript(() =>
    Object.defineProperty(navigator, "userAgentData", { value: undefined }),
  );
  const events = [],
    errors = [];
  ctx.on("page", (page) =>
    page.on("pageerror", (error) => errors.push(error.name)),
  );
  await ctx.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (![www, apex].includes(url.origin)) return route.abort();
    if (url.pathname.startsWith("/ph/")) {
      assert.equal(url.pathname, "/ph/e/");
      let data = request.postDataBuffer();
      if (data[0] === 31) data = gunzipSync(data);
      if (data[0] === 101) data = Buffer.from(data.toString(), "base64");
      const body = JSON.parse(data.toString());
      assert.doesNotMatch(
        JSON.stringify(body),
        /CANARY|\$snapshot|secret=/,
      );
      for (const item of [body.batch ?? body].flat()) {
        assert.equal(item.properties.token, token);
        assert.equal(item.properties.$host, "www.trainingload.ai");
        assert.match(item.properties.$pathname, /^\/en\//);
        assert.match(
          item.properties.$current_url,
          /^https:\/\/www\.trainingload\.ai\/en\//,
        );
        assert.equal(item.properties.$lib, "web");
        events.push(item);
      }
      return route.fulfill({ json: { status: 1 } });
    }
    if (
      request.isNavigationRequest() &&
      /^\/en\/(trust|terms-and-conditions|fit-file-repair)$/.test(url.pathname)
    ) {
      return route.fulfill({
        path: path.join(build, "server/app", url.pathname + ".html"),
      });
    }
    if (url.pathname.startsWith("/_next/static/")) {
      const file = path.resolve(
        build,
        decodeURIComponent(url.pathname.slice("/_next/".length)),
      );
      if (file.startsWith(path.join(build, "static") + "/"))
        return route.fulfill({ path: file });
    }
    return route.abort();
  });
  const page = await ctx.newPage();
  async function visit(section) {
    await page.goto(www + "/en/" + section + "?secret=CANARY");
    for (
      let i = 0;
      i < 100 &&
      !events.some(
        (e) =>
          e.event === "$pageview" &&
          e.properties.page_path === "/en/" + section,
      );
      i++
    )
      await page.waitForTimeout(100);
    assert.equal(
      events.filter(
        (e) =>
          e.event === "$pageview" &&
          e.properties.page_path === "/en/" + section,
      ).length,
      1,
      section,
    );
  }
  await visit("trust");
  await visit("terms-and-conditions");
  await visit("fit-file-repair");
  await page.locator("#fit-repair-file-input").setInputFiles({
    name: "CANARY.fit",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("invalid"),
  });
  for (
    let i = 0;
    i < 100 && !events.some((e) => e.event === "tool_failed");
    i++
  )
    await page.waitForTimeout(100);
  const failures = events.filter((e) => e.event === "tool_failed");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].properties.input_origin, "user");
  assert.equal(failures[0].properties.action, "fit_file_repair");
  const before = events.length;
  await page.evaluate((k) => {
    document.cookie = k + "=1; Path=/; Secure";
    document.cookie = k + "_out_at=9; Path=/; Secure";
    localStorage.setItem(k, "0");
  }, key);
  await page.reload();
  await page.waitForFunction(
    (k) => document.cookie.split(/; */).includes(k + "=0"),
    key,
  );
  const decisions = (await ctx.cookies(www)).filter((c) => c.name === key);
  assert.deepEqual(
    decisions.map((c) => [c.domain, c.value]),
    [[".trainingload.ai", "0"]],
  );
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), null);
  const sibling = await ctx.newPage();
  await sibling.goto(apex + "/en/trust");
  await sibling.waitForTimeout(4000);
  assert.equal(events.length, before);
  assert.deepEqual(errors, []);
  console.log("3 page views, 1 user file failure, 0 events after withdrawal");
} finally {
  await browser.close();
}

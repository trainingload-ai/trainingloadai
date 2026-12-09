import { expect, test } from "@playwright/test";
import { openCoachFixture } from "./fixtures/coach-page";

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: view, edit and reconcile the current athlete.md`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await openCoachFixture(page, undefined, { navigate: false });
    let document = { name: "athlete.md", version: 1, updatedAt: "2026-12-09T02:00:00Z", maxLength: 32000,
      markdown: "# 运动员记忆\n\n## 长期偏好与日常约束\n\n- 在恢复状态允许时，希望安排适量主动恢复。\n\n## 近期情况\n\n- 12 月 9 日自述足底疼痛目前对训练影响较小。" };
    await page.route("**/athlete-memory/document", async (route) => {
      if (route.request().method() === "PUT") {
        const input = route.request().postDataJSON();
        if (input.expectedVersion !== document.version) return route.fulfill({ status: 409, json: { message: "Conflict" } });
        document = { ...document, markdown: input.markdown, version: document.version + 1 };
      }
      return route.fulfill({ json: { data: document } });
    });
    let enabled = true;
    await page.route("**/athlete-memory/preference", (route) => {
      if (route.request().method() === "PUT") enabled = route.request().postDataJSON().enabled;
      return route.fulfill({ json: { data: { available: true, enabled, effectiveEnabled: enabled, consentRequired: false, updatedAt: null } } });
    });
    await page.goto("/zh/account/athlete-memory");
    await expect(page.getByRole("article", { name: "athlete.md" })).toHaveText(document.markdown);
    await expect(page.getByRole("button", { name: "下载 Markdown" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "跨对话记忆" })).toBeChecked();
    await page.screenshot({ path: testInfo.outputPath(`athlete-memory-${theme}.png`), fullPage: true });
    await page.getByRole("button", { name: "修改记忆", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "记忆正文" });
    await editor.fill("# 运动员记忆\n\n- 我的偏好：周末安排长距离训练。");
    document = { ...document, version: 2, markdown: "# 运动员记忆\n\n- 教练刚补充的近期情况。" };
    await page.getByRole("button", { name: "保存修改", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "文档已更新" })).toBeVisible();
    await expect(editor).toHaveValue("# 运动员记忆\n\n- 我的偏好：周末安排长距离训练。");
    await expect(page.getByText("# 运动员记忆\n\n- 教练刚补充的近期情况。", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "基于此版本继续编辑" }).click();
    await page.getByRole("button", { name: "保存修改", exact: true }).click();
    await expect(page.getByRole("article", { name: "athlete.md" })).toContainText("周末安排长距离训练");
    expect(document.version).toBe(3);
    await page.getByRole("switch", { name: "跨对话记忆" }).click();
    await expect(page.getByRole("switch", { name: "跨对话记忆" })).not.toBeChecked();
    expect(await page.evaluate(() => window.document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}

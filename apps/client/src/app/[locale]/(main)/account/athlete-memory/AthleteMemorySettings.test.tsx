import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFetchError } from "@/lib/api-error";
import { AthleteMemorySettings } from "./AthleteMemorySettings";

const mocks = vi.hoisted(() => ({
  document: { name: "athlete.md", markdown: "# 运动员记忆\n\n- 偏好晨练", version: 1, updatedAt: "2026-12-09T00:00:00Z", maxLength: 32000 },
  preference: { available: true, enabled: true, effectiveEnabled: true, consentRequired: false, updatedAt: null },
  fetch: vi.fn(), save: vi.fn(), update: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next-intl", () => ({ useLocale: () => "zh", useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/api/athlete-memory", () => ({
  fetchAthleteMemoryDocument: mocks.fetch, saveAthleteMemoryDocument: mocks.save,
  fetchAthleteMemoryPreference: async () => mocks.preference, updateAthleteMemoryPreference: mocks.update,
}));
function show() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AthleteMemorySettings /></QueryClientProvider>);
}
beforeEach(() => {
  mocks.document = { name: "athlete.md", markdown: "# 运动员记忆\n\n- 偏好晨练", version: 1, updatedAt: "2026-12-09T00:00:00Z", maxLength: 32000 };
  mocks.preference = { available: true, enabled: true, effectiveEnabled: true, consentRequired: false, updatedAt: null };
  mocks.fetch.mockReset().mockImplementation(async () => mocks.document);
  mocks.save.mockReset().mockImplementation(async (input) => ({ ...mocks.document, markdown: input.markdown, version: input.expectedVersion + 1 }));
  mocks.update.mockReset().mockResolvedValue(mocks.preference);
});
describe("athlete.md settings", () => {
  it("omits the placeholder timestamp until the athlete saves a document", async () => {
    mocks.document = { ...mocks.document, markdown: "", updatedAt: new Date(0).toISOString() };
    show();
    expect(await screen.findByText("emptyDescription")).toBeInTheDocument();
    expect(screen.queryByText("updatedAt")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "edit" })).toBeEnabled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("shows the exact document source and opens the full text for editing", async () => {
    const user = userEvent.setup(); show();
    expect((await screen.findByRole("article", { name: "athlete.md" })).textContent).toBe(mocks.document.markdown);
    expect(screen.getByText("updatedAt")).toBeInTheDocument();
    expect(screen.queryByText("SUPERSEDED")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "edit" }));
    expect(screen.getByRole("textbox", { name: "documentLabel" })).toHaveValue(mocks.document.markdown);
  });
  it("saves the complete document against the version that was edited", async () => {
    const user = userEvent.setup(); show(); await screen.findByRole("article", { name: "athlete.md" });
    await user.click(screen.getByRole("button", { name: "edit" }));
    const editor = screen.getByRole("textbox", { name: "documentLabel" });
    await user.clear(editor); await user.type(editor, "# 运动员记忆\n\n- 改为晚练");
    await user.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ markdown: "# 运动员记忆\n\n- 改为晚练", expectedVersion: 1 }, expect.anything()));
    await waitFor(() => expect(screen.getByRole("article", { name: "athlete.md" }).textContent).toBe("# 运动员记忆\n\n- 改为晚练"));
  });
  it("keeps the local draft on a conflict and requires reviewing the latest version", async () => {
    const user = userEvent.setup(); show(); await screen.findByRole("article", { name: "athlete.md" });
    await user.click(screen.getByRole("button", { name: "edit" }));
    const editor = screen.getByRole("textbox", { name: "documentLabel" });
    await user.clear(editor); await user.type(editor, "- 我的本地修改");
    mocks.document = { ...mocks.document, version: 2, markdown: "- 教练补充的近期情况" };
    mocks.save.mockRejectedValueOnce(new ApiFetchError("conflict", 409));
    await user.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByText("documentConflict")).toBeInTheDocument();
    expect(editor).toHaveValue("- 我的本地修改");
    expect(await screen.findByText("- 教练补充的近期情况")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "save" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "reviewedLatest" }));
    await user.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.save).toHaveBeenLastCalledWith({ markdown: "- 我的本地修改", expectedVersion: 2 }, expect.anything()));
  });
  it("allows saving an empty document", async () => {
    const user = userEvent.setup(); show(); await screen.findByRole("article", { name: "athlete.md" });
    await user.click(screen.getByRole("button", { name: "edit" }));
    await user.clear(screen.getByRole("textbox", { name: "documentLabel" }));
    await user.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByText("emptyDescription")).toBeInTheDocument();
  });
  it("keeps the user's memory preference visible when AI consent is pending", async () => {
    mocks.preference = { ...mocks.preference, effectiveEnabled: false, consentRequired: true }; show();
    const toggle = await screen.findByRole("switch", { name: "toggleTitle" });
    await waitFor(() => expect(toggle).toBeChecked()); expect(screen.getByText("consentRequired")).toBeInTheDocument();
  });

  it("AS05: purges cached markdown and export action immediately after clear even if follow-up GET fails", async () => {
    const user = userEvent.setup();
    show();
    expect((await screen.findByRole("article", { name: "athlete.md" })).textContent).toContain("偏好晨练");

    mocks.update.mockResolvedValueOnce({
      ...mocks.preference,
      enabled: false,
      effectiveEnabled: false,
      cleared: true,
      documentVersion: 2,
    });
    mocks.fetch.mockRejectedValueOnce(new Error("GET failed after clear"));

    await user.click(screen.getByRole("button", { name: "clearAction" }));
    const confirmButtons = await screen.findAllByRole("button", { name: "clearAction" });
    await user.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(screen.queryByRole("article", { name: "athlete.md" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "export" })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("button", { name: "retry" })).toBeInTheDocument();
  });

  it("AS06: invalidates today advice and home summary queries when saving or clearing memory", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    render(
      <QueryClientProvider client={queryClient}>
        <AthleteMemorySettings />
      </QueryClientProvider>,
    );
    await screen.findByRole("article", { name: "athlete.md" });

    await user.click(screen.getByRole("button", { name: "edit" }));
    await user.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["v2-home-today-advice"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["v2-home"],
      });
    });
  });

  it("RO02: rejects clear confirmation when server does not explicitly return cleared=true", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByRole("article", { name: "athlete.md" });
    mocks.update.mockResolvedValueOnce({
      ...mocks.preference,
      enabled: false,
      effectiveEnabled: false,
      // legacy server omits cleared: true
    });

    await user.click(screen.getByRole("button", { name: "clearAction" }));
    const confirmButtons = await screen.findAllByRole("button", { name: "clearAction" });
    await user.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ enabled: false, clear: true }));
    // Document remains untouched locally because clear was not confirmed
    expect(screen.getByRole("article", { name: "athlete.md" })).toBeInTheDocument();
  });
});
